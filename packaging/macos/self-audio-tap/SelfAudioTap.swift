import AudioToolbox
import CoreAudio
import Darwin
import Foundation

// packaging/macos/self-audio-tap/SelfAudioTap.swift
// 采集 Folia 自己这一组进程正在放的声音（Apple Music 伴侣程序、HiFi 的 mpv），只用来驱动画面的律动和频谱（issue #1326）。
// 只采「负责进程」和自己相同的进程：别的应用的声音一概不采。不写盘、不联网、不改动原来的声音；
// 混成单声道 16 位后经 stdout 交给父进程，stdin 关掉（父进程没了）就退出。需要 macOS 14.2（更旧的系统起不来）和用户授予的系统音频录制权限。
//
// stdout 的一帧：4 字节小端长度 + 1 字节类型 + 内容。类型 0 是 JSON 状态，1 是 PCM（Int16 小端单声道）。

// 系统隐私权限按它归属（TCC）：子进程和它起的 XPC 服务都归到同一个应用。
@_silgen_name("responsibility_get_pid_responsible_for_pid")
private func responsiblePid(_ pid: pid_t) -> pid_t

private let writer = DispatchQueue(label: "folia.tap.out")

private func emit(_ type: UInt8, _ payload: Data) {
    writer.async {
        var length = UInt32(payload.count).littleEndian
        var frame = Data(bytes: &length, count: 4)
        frame.append(type)
        frame.append(payload)
        frame.withUnsafeBytes { raw in
            var offset = 0
            while offset < raw.count {
                let written = write(STDOUT_FILENO, raw.baseAddress! + offset, raw.count - offset)
                if written <= 0 { exit(0) }
                offset += written
            }
        }
    }
}

private func report(_ state: String, _ fields: [String: Any] = [:]) {
    var record = fields
    record["state"] = state
    if let data = try? JSONSerialization.data(withJSONObject: record, options: [.sortedKeys]) { emit(0, data) }
}

private func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}

private func read<T>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ fallback: T) -> T {
    var where_ = address(selector)
    var value = fallback
    var size = UInt32(MemoryLayout<T>.size)
    _ = withUnsafeMutablePointer(to: &value) { AudioObjectGetPropertyData(object, &where_, 0, nil, &size, $0) }
    return value
}

final class SelfAudioTap {
    private let queue = DispatchQueue(label: "folia.tap.io", qos: .userInteractive)
    private let owner = responsiblePid(getpid())
    private var tap = AudioObjectID(kAudioObjectUnknown)
    private var device = AudioObjectID(kAudioObjectUnknown)
    private var proc: AudioDeviceIOProcID?
    private var target: [AudioObjectID] = []
    private var samples: [Int16] = []
    private var lastError = ""

    /// 和自己同一个负责进程、正在出声的那些；自己不算。
    private func sounding() -> [AudioObjectID] {
        let system = AudioObjectID(kAudioObjectSystemObject)
        var list = address(kAudioHardwarePropertyProcessObjectList)
        var size = UInt32(0)
        guard AudioObjectGetPropertyDataSize(system, &list, 0, nil, &size) == noErr, size > 0 else { return [] }
        var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(system, &list, 0, nil, &size, &ids) == noErr else { return [] }
        return ids.filter { object in
            let pid: pid_t = read(object, kAudioProcessPropertyPID, -1)
            guard pid > 0, pid != getpid(), responsiblePid(pid) == owner else { return false }
            return read(object, kAudioProcessPropertyIsRunningOutput, UInt32(0)) != 0
        }.sorted()
    }

    /// 出声的进程会换（换歌时 WebKit 换一个、mpv 重启），定时核对；没变就什么都不做。
    func refresh() {
        let now = sounding()
        if now == target { return }
        stop()
        if now.isEmpty { report("idle"); return }
        start(now)
    }

    private func fail(_ stage: String, _ code: OSStatus) {
        stop()
        let key = "\(stage):\(code)"
        if key != lastError { report("failed", ["stage": stage, "code": Int(code)]) }
        lastError = key
    }

    private func start(_ objects: [AudioObjectID]) {
        let description = CATapDescription(stereoMixdownOfProcesses: objects)
        description.isPrivate = true
        description.muteBehavior = .unmuted
        description.name = "Folia"
        var status = AudioHardwareCreateProcessTap(description, &tap)
        guard status == noErr else { tap = AudioObjectID(kAudioObjectUnknown); fail("tap", status); return }
        let aggregate: [String: Any] = [
            kAudioAggregateDeviceNameKey: "Folia Self Tap",
            kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceTapListKey: [[
                kAudioSubTapUIDKey: description.uuid.uuidString,
                kAudioSubTapDriftCompensationKey: true,
            ]],
        ]
        status = AudioHardwareCreateAggregateDevice(aggregate as CFDictionary, &device)
        guard status == noErr else { device = AudioObjectID(kAudioObjectUnknown); fail("device", status); return }
        let format = read(tap, kAudioTapPropertyFormat, AudioStreamBasicDescription())
        let rate = format.mSampleRate > 0 ? format.mSampleRate : 48000
        let channels = max(1, Int(format.mChannelsPerFrame))
        let batch = max(128, Int(rate / 100))
        samples.removeAll(keepingCapacity: true)
        status = AudioDeviceCreateIOProcIDWithBlock(&proc, device, queue) { [weak self] _, input, _, _, _ in
            guard let self else { return }
            let buffers = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
            guard let first = buffers.first, let data = first.mData?.assumingMemoryBound(to: Float.self) else { return }
            let frames = Int(first.mDataByteSize) / MemoryLayout<Float>.size / channels
            for frame in 0 ..< frames {
                var sum: Float = 0
                for channel in 0 ..< channels { sum += data[frame * channels + channel] }
                self.samples.append(Int16(max(-1, min(1, sum / Float(channels))) * 32767))
            }
            if self.samples.count >= batch {
                let bytes = self.samples.withUnsafeBufferPointer { Data(buffer: $0) }
                self.samples.removeAll(keepingCapacity: true)
                emit(1, bytes)
            }
        }
        guard status == noErr else { proc = nil; fail("io", status); return }
        status = AudioDeviceStart(device, proc)
        guard status == noErr else { fail("start", status); return }
        target = objects
        lastError = ""
        report("running", ["sampleRate": Int(rate)])
    }

    func stop() {
        if let proc {
            AudioDeviceStop(device, proc)
            AudioDeviceDestroyIOProcID(device, proc)
        }
        if device != AudioObjectID(kAudioObjectUnknown) { AudioHardwareDestroyAggregateDevice(device) }
        if tap != AudioObjectID(kAudioObjectUnknown) { AudioHardwareDestroyProcessTap(tap) }
        proc = nil
        device = AudioObjectID(kAudioObjectUnknown)
        tap = AudioObjectID(kAudioObjectUnknown)
        target = []
    }
}

signal(SIGPIPE, SIG_IGN)

report("idle")
let selfTap = SelfAudioTap()
let control = DispatchQueue(label: "folia.tap.control")
let timer = DispatchSource.makeTimerSource(queue: control)
timer.schedule(deadline: .now(), repeating: .milliseconds(500))
timer.setEventHandler { selfTap.refresh() }
timer.resume()

FileHandle.standardInput.readabilityHandler = { handle in
    if handle.availableData.isEmpty {
        handle.readabilityHandler = nil
        control.async {
            selfTap.stop()
            exit(0)
        }
    }
}
dispatchMain()
