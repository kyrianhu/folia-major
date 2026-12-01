#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>
#include <objbase.h>
#include <propidl.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// packaging/windows/self-audio-tap/selfAudioTap.cpp
// 采集 Folia 自己这一组进程正在放的声音（Apple Music 伴侣程序、HiFi 的 mpv），只用来驱动画面的律动和频谱（issue #1326）。
// macOS 那份（packaging/macos/self-audio-tap/SelfAudioTap.swift）的 Windows 版，交给主进程的东西完全一样。
// 用 WASAPI 的进程回环，只采参数里那个进程和它的子进程：别的应用的声音一概不采。不写盘、不联网、不改动原来的声音；
// 混成单声道 16 位后经 stdout 交给父进程，stdin 关掉（父进程没了）就退出。需要 Windows 10 2004（19041），不需要用户授权。
//
// 用法：FoliaAudioTap.exe <Folia 主进程的 pid>
// stdout 的一帧：4 字节小端长度 + 1 字节类型 + 内容。类型 0 是 JSON 状态，1 是 PCM（Int16 小端单声道）。
//
// 进程回环没人出声时也一直给静音，独占输出则整段都是静音：静音超过 kIdleAfterMs 就报 idle、不再交 PCM，
// 画面退回自己的呼吸（和 macOS 上没有进程在出声时一样），再有声音时重新报 running。
// 一直听不到就每 kRearmAfterMs 重新接一次：接上之后才起来的播放器（换歌重启的 mpv、伴侣程序）算不算在内，文档没有写明。

namespace {

const ULONGLONG kIdleAfterMs = 1500;
const ULONGLONG kRearmAfterMs = 5000;
const DWORD kRetryMs = 2000;
const DWORD kActivateTimeoutMs = 5000;
const REFERENCE_TIME kBufferHns = 2000000; // 200 ms
const UINT32 kMaxFramesPerEmit = 4800;

// audioclientactivationparams.h（Windows SDK 10.0.20348）：mingw-w64 没有这个头文件，照它的布局写在这里。
const wchar_t kProcessLoopbackDevice[] = L"VAD\\Process_Loopback";
const int kActivationTypeProcessLoopback = 1;
const int kIncludeTargetProcessTree = 0;
struct ActivationParams {
    int activationType;
    DWORD targetProcessId;
    int processLoopbackMode;
};

typedef HRESULT(STDAPICALLTYPE* ActivateFn)(LPCWSTR, REFIID, PROPVARIANT*, IActivateAudioInterfaceCompletionHandler*,
                                            IActivateAudioInterfaceAsyncOperation**);

// {94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90}：没有它，激活要求处理器在 STA 里，直接拒绝。
const IID kAgileObject = {0x94ea2b94, 0xe9cc, 0x49e0, {0xc0, 0xff, 0xee, 0x64, 0xca, 0x8f, 0x5b, 0x90}};

struct Failure {
    const char* stage;
    HRESULT code;
};

void writeAll(const void* data, DWORD size) {
    static HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE);
    const char* bytes = static_cast<const char*>(data);
    while (size > 0) {
        DWORD written = 0;
        if (!WriteFile(out, bytes, size, &written, nullptr) || written == 0) ExitProcess(0);
        bytes += written;
        size -= written;
    }
}

// 只有采集线程写 stdout，不用锁。
void emitFrame(uint8_t type, const void* payload, uint32_t size) {
    uint8_t head[5] = {
        static_cast<uint8_t>(size), static_cast<uint8_t>(size >> 8), static_cast<uint8_t>(size >> 16),
        static_cast<uint8_t>(size >> 24), type,
    };
    writeAll(head, sizeof(head));
    if (size > 0) writeAll(payload, size);
}

void emitText(const char* text) { emitFrame(0, text, static_cast<uint32_t>(strlen(text))); }

void reportRunning(DWORD sampleRate) {
    char text[64];
    snprintf(text, sizeof(text), "{\"state\":\"running\",\"sampleRate\":%lu}", static_cast<unsigned long>(sampleRate));
    emitText(text);
}

void reportFailed(const Failure& failure) {
    char text[96];
    snprintf(text, sizeof(text), "{\"state\":\"failed\",\"stage\":\"%s\",\"code\":%ld}", failure.stage, static_cast<long>(failure.code));
    emitText(text);
}

// 父进程关掉 stdin（或者没了）就走；读到的内容不看。
DWORD WINAPI watchParent(LPVOID) {
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    char bytes[64];
    DWORD got = 0;
    while (ReadFile(in, bytes, sizeof(bytes), &got, nullptr) && got > 0) {
    }
    ExitProcess(0);
}

class ActivationHandler final : public IActivateAudioInterfaceCompletionHandler {
public:
    ActivationHandler() : references_(1), done_(CreateEventW(nullptr, TRUE, FALSE, nullptr)) {}

    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** object) override {
        if (!object) return E_POINTER;
        if (IsEqualIID(id, __uuidof(IUnknown)) || IsEqualIID(id, kAgileObject)
            || IsEqualIID(id, __uuidof(IActivateAudioInterfaceCompletionHandler))) {
            *object = static_cast<IActivateAudioInterfaceCompletionHandler*>(this);
            AddRef();
            return S_OK;
        }
        *object = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return static_cast<ULONG>(InterlockedIncrement(&references_)); }
    ULONG STDMETHODCALLTYPE Release() override {
        const LONG left = InterlockedDecrement(&references_);
        if (left == 0) delete this;
        return static_cast<ULONG>(left);
    }
    HRESULT STDMETHODCALLTYPE ActivateCompleted(IActivateAudioInterfaceAsyncOperation*) override {
        SetEvent(done_);
        return S_OK;
    }
    bool wait() const { return WaitForSingleObject(done_, kActivateTimeoutMs) == WAIT_OBJECT_0; }

private:
    ~ActivationHandler() { CloseHandle(done_); }
    LONG references_;
    HANDLE done_;
};

HRESULT activate(ActivateFn activateAsync, DWORD pid, IAudioClient** client) {
    *client = nullptr;
    ActivationParams params = {kActivationTypeProcessLoopback, pid, kIncludeTargetProcessTree};
    PROPVARIANT value;
    ZeroMemory(&value, sizeof(value));
    value.vt = VT_BLOB;
    value.blob.cbSize = sizeof(params);
    value.blob.pBlobData = reinterpret_cast<BYTE*>(&params);

    ActivationHandler* handler = new ActivationHandler();
    IActivateAudioInterfaceAsyncOperation* operation = nullptr;
    HRESULT status = activateAsync(kProcessLoopbackDevice, __uuidof(IAudioClient), &value, handler, &operation);
    if (SUCCEEDED(status)) {
        if (!handler->wait()) {
            status = HRESULT_FROM_WIN32(ERROR_TIMEOUT);
        } else {
            HRESULT activated = E_UNEXPECTED;
            IUnknown* object = nullptr;
            status = operation->GetActivateResult(&activated, &object);
            if (SUCCEEDED(status)) status = activated;
            if (SUCCEEDED(status)) status = object ? object->QueryInterface(__uuidof(IAudioClient), reinterpret_cast<void**>(client)) : E_POINTER;
            if (object) object->Release();
        }
    }
    if (operation) operation->Release();
    handler->Release();
    return status;
}

struct Format {
    WAVEFORMATEX wave;
    DWORD flags;
};

// 先要 48 kHz 浮点、让系统转；不行再用微软示例里的 44.1 kHz 16 位。
Format formatOf(bool floating) {
    Format format;
    ZeroMemory(&format, sizeof(format));
    format.wave.wFormatTag = floating ? 3 /* WAVE_FORMAT_IEEE_FLOAT */ : 1 /* WAVE_FORMAT_PCM */;
    format.wave.nChannels = 2;
    format.wave.nSamplesPerSec = floating ? 48000 : 44100;
    format.wave.wBitsPerSample = floating ? 32 : 16;
    format.wave.nBlockAlign = static_cast<WORD>(format.wave.nChannels * format.wave.wBitsPerSample / 8);
    format.wave.nAvgBytesPerSec = format.wave.nSamplesPerSec * format.wave.nBlockAlign;
    format.flags = AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK
        | (floating ? (AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY) : 0);
    return format;
}

int16_t toInt16(float value) {
    // 写成「在范围里才用」：NaN 落到 0。
    if (!(value > -1.0f)) return value <= -1.0f ? -32767 : 0;
    if (!(value < 1.0f)) return 32767;
    return static_cast<int16_t>(value * 32767.0f);
}

// 把采来的交出去：攒够 10 ms 一段；只有静音时不交。
class Output {
public:
    explicit Output(DWORD sampleRate) : sampleRate_(sampleRate), batch_(sampleRate / 100), count_(0), loud_(false), sounding_(false), lastSoundAt_(GetTickCount64()) {}

    void push(int16_t sample) {
        samples_[count_++] = sample;
        if (sample != 0) loud_ = true;
        if (count_ >= kMaxFramesPerEmit) flush();
    }
    void packetEnd() {
        if (count_ >= batch_) flush();
    }
    /** 隔一会儿叫一次：没有声音够久了就报 idle。 */
    void settle() {
        if (!sounding_ || GetTickCount64() - lastSoundAt_ < kIdleAfterMs) return;
        sounding_ = false;
        count_ = 0;
        loud_ = false;
        emitText("{\"state\":\"idle\"}");
    }
    bool quietFor(ULONGLONG ms) const { return !sounding_ && GetTickCount64() - lastSoundAt_ >= ms; }

private:
    void flush() {
        if (loud_) {
            lastSoundAt_ = GetTickCount64();
            if (!sounding_) {
                sounding_ = true;
                reportRunning(sampleRate_);
            }
        }
        if (sounding_) emitFrame(1, samples_, count_ * static_cast<uint32_t>(sizeof(int16_t)));
        count_ = 0;
        loud_ = false;
    }

    DWORD sampleRate_;
    UINT32 batch_;
    UINT32 count_;
    bool loud_;
    bool sounding_;
    ULONGLONG lastSoundAt_;
    int16_t samples_[kMaxFramesPerEmit];
};

HRESULT drain(IAudioCaptureClient* capture, const WAVEFORMATEX& wave, bool floating, Output& output) {
    for (;;) {
        UINT32 packet = 0;
        HRESULT status = capture->GetNextPacketSize(&packet);
        if (FAILED(status)) return status;
        if (packet == 0) return S_OK;
        BYTE* data = nullptr;
        UINT32 frames = 0;
        DWORD flags = 0;
        status = capture->GetBuffer(&data, &frames, &flags, nullptr, nullptr);
        if (FAILED(status)) return status;
        if (status == AUDCLNT_S_BUFFER_EMPTY) return S_OK;
        const bool silent = data == nullptr || (flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0;
        const UINT32 channels = wave.nChannels;
        for (UINT32 frame = 0; frame < frames; ++frame) {
            float sum = 0;
            if (!silent) {
                for (UINT32 channel = 0; channel < channels; ++channel) {
                    const UINT32 at = frame * channels + channel;
                    sum += floating ? reinterpret_cast<const float*>(data)[at] : static_cast<float>(reinterpret_cast<const int16_t*>(data)[at]) / 32768.0f;
                }
            }
            output.push(toInt16(sum / static_cast<float>(channels)));
        }
        output.packetEnd();
        status = capture->ReleaseBuffer(frames);
        if (FAILED(status)) return status;
    }
}

/** 采一轮；回来就是断了，说断在哪一步。没有断、只是该重新接一次时 stage 是 nullptr。 */
Failure captureWith(ActivateFn activateAsync, DWORD pid, bool floating) {
    IAudioClient* client = nullptr;
    HRESULT status = activate(activateAsync, pid, &client);
    if (FAILED(status)) return {"activate", status};

    const Format format = formatOf(floating);
    status = client->Initialize(AUDCLNT_SHAREMODE_SHARED, format.flags, kBufferHns, 0, &format.wave, nullptr);
    if (FAILED(status)) {
        client->Release();
        return {"initialize", status};
    }

    HANDLE ready = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    IAudioCaptureClient* capture = nullptr;
    const char* stage = "event";
    status = ready ? client->SetEventHandle(ready) : E_OUTOFMEMORY;
    if (SUCCEEDED(status)) {
        stage = "service";
        status = client->GetService(__uuidof(IAudioCaptureClient), reinterpret_cast<void**>(&capture));
    }
    if (SUCCEEDED(status)) {
        stage = "start";
        status = client->Start();
    }
    if (SUCCEEDED(status)) {
        stage = "read";
        // 约 10 KB，放堆上。
        Output* output = new Output(format.wave.nSamplesPerSec);
        while (SUCCEEDED(status)) {
            WaitForSingleObject(ready, 200);
            status = drain(capture, format.wave, floating, *output);
            output->settle();
            if (SUCCEEDED(status) && output->quietFor(kRearmAfterMs)) {
                stage = nullptr;
                break;
            }
        }
        delete output;
        client->Stop();
    }
    if (capture) capture->Release();
    client->Release();
    if (ready) CloseHandle(ready);
    return {stage, status};
}

bool sameFailure(const Failure& left, const Failure& right) {
    return left.stage && right.stage && strcmp(left.stage, right.stage) == 0 && left.code == right.code;
}

} // namespace

int main(int argc, char** argv) {
    const unsigned long pid = argc > 1 ? strtoul(argv[1], nullptr, 10) : 0;
    if (pid == 0) return 2;

    emitText("{\"state\":\"idle\"}");
    HANDLE watcher = CreateThread(nullptr, 0, watchParent, nullptr, 0, nullptr);
    if (!watcher) return 3;
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);

    Failure last = {nullptr, S_OK};
    const HRESULT initialized = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    HMODULE library = LoadLibraryExW(L"mmdevapi.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    FARPROC entry = library ? GetProcAddress(library, "ActivateAudioInterfaceAsync") : nullptr;
    ActivateFn activateAsync = nullptr;
    static_assert(sizeof(activateAsync) == sizeof(entry), "function pointers differ in size");
    memcpy(&activateAsync, &entry, sizeof(entry));
    if (FAILED(initialized) || !activateAsync) {
        reportFailed({"system", FAILED(initialized) ? initialized : E_NOTIMPL});
        WaitForSingleObject(watcher, INFINITE);
        return 0;
    }

    bool floating = true;
    for (;;) {
        Failure failure = captureWith(activateAsync, pid, floating);
        // 这种格式起不来，换另一种再试一次；采到一半断的（睡眠、换声卡）不换。
        if (failure.stage && strcmp(failure.stage, "initialize") == 0) {
            floating = !floating;
            failure = captureWith(activateAsync, pid, floating);
        }
        if (!failure.stage) {
            // 重新接一次，不是出错。之前报过 failed 的话，这一轮已经接上了。
            if (last.stage) emitText("{\"state\":\"idle\"}");
            last = failure;
            continue;
        }
        if (!sameFailure(failure, last)) reportFailed(failure);
        last = failure;
        Sleep(kRetryMs);
    }
}
