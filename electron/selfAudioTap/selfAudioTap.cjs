'use strict';

const fs = require('fs');
const { spawn: childSpawn } = require('child_process');
const { createSenderGuardedHandler } = require('../ipcAccessGuard.cjs');

// electron/selfAudioTap/selfAudioTap.cjs
// 采集助手 FoliaAudioTap（packaging/macos/self-audio-tap/、packaging/windows/self-audio-tap/）的主进程这一半：主窗口说要
// 就起它，把它交来的单声道 PCM 转给主窗口分析，画面据此律动（声音不经过 Folia 的播放：外部播放器、HiFi 的 mpv）。助手只采
// Folia 自己这组进程的声音（macOS 上它自己认；Windows 上把主进程的 pid 交给它，采这个进程和它的子进程）；
// 字节只转给主窗口，不写盘。窗口没了、关掉设置、退出时停掉它。它自己退了（没授权、系统太旧）就报状态，不反复重启。

const MAX_FRAME_BYTES = 256 * 1024;
const SUPPORTED_PLATFORMS = new Set(['darwin', 'win32']);
const PUSH_CHANNELS = Object.freeze({ chunk: 'self-audio-tap:chunk', state: 'self-audio-tap:state' });

/** 把 stdout 的字节流拆成一帧帧（4 字节小端长度 + 1 字节类型 + 内容）；长度不像话时为 false，这条流不能再用。 */
const createFrameReader = (onFrame) => {
    let pending = Buffer.alloc(0);
    return (chunk) => {
        pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
        while (pending.length >= 5) {
            const length = pending.readUInt32LE(0);
            if (length > MAX_FRAME_BYTES) return false;
            if (pending.length < 5 + length) break;
            onFrame(pending[4], pending.subarray(5, 5 + length));
            pending = pending.subarray(5 + length);
        }
        return true;
    };
};

const parseState = (bytes) => {
    try {
        const value = JSON.parse(bytes.toString('utf8'));
        if (!value || typeof value !== 'object' || !['idle', 'running', 'failed'].includes(value.state)) return null;
        const sampleRate = Number.isFinite(value.sampleRate) && value.sampleRate >= 8000 && value.sampleRate <= 384000 ? value.sampleRate : null;
        return {
            state: value.state,
            sampleRate,
            stage: typeof value.stage === 'string' ? value.stage.slice(0, 32) : null,
            code: Number.isInteger(value.code) ? value.code : null,
        };
    } catch {
        return null;
    }
};

function registerSelfAudioTap({
    ipcMain,
    isTrustedSender,
    executablePath,
    getMainWindow,
    platform = process.platform,
    ownPid = process.pid,
    existsSync = fs.existsSync,
    spawn = childSpawn,
    logInfo = (...args) => console.info(...args),
    logWarn = (...args) => console.warn(...args),
}) {
    let child = null;
    let last = { state: 'off', sampleRate: null, stage: null, code: null };

    const send = (channel, payload) => {
        const win = getMainWindow();
        const contents = win && !win.isDestroyed() ? win.webContents : null;
        if (!contents || contents.isDestroyed()) return;
        try {
            contents.send(channel, payload);
        } catch (error) {
            logWarn(`[SelfAudioTap] could not push ${channel}`, error);
        }
    };

    const setState = (next) => {
        if (next.state === last.state && next.sampleRate === last.sampleRate && next.code === last.code) return;
        last = next;
        logInfo('[SelfAudioTap]', next);
        send(PUSH_CHANNELS.state, next);
    };
    const simple = state => ({ state, sampleRate: null, stage: null, code: null });

    const isSupported = () => SUPPORTED_PLATFORMS.has(platform) && existsSync(executablePath());

    const stop = () => {
        const instance = child;
        child = null;
        if (instance) {
            try { instance.stdin.end(); } catch { /* already gone */ }
            const timer = setTimeout(() => instance.kill('SIGKILL'), 1000);
            timer.unref?.();
            instance.once('exit', () => clearTimeout(timer));
        }
        setState(simple('off'));
    };

    const start = () => {
        if (child) return;
        if (!isSupported()) { setState(simple('unsupported')); return; }
        let instance;
        try {
            instance = spawn(executablePath(), platform === 'win32' ? [String(ownPid)] : [], {
                stdio: ['pipe', 'pipe', 'ignore'],
                windowsHide: true,
            });
        } catch (error) {
            logWarn('[SelfAudioTap] could not start', error);
            setState(simple('unsupported'));
            return;
        }
        child = instance;
        const read = createFrameReader((type, payload) => {
            if (instance !== child) return;
            if (type === 1) {
                send(PUSH_CHANNELS.chunk, new Uint8Array(payload));
                return;
            }
            const state = type === 0 ? parseState(payload) : null;
            if (state) setState(state);
        });
        instance.stdout.on('data', (chunk) => {
            if (read(chunk) || instance !== child) return;
            logWarn('[SelfAudioTap] the helper sent a frame that cannot be read, stopping it');
            stop();
        });
        instance.stdin.on('error', () => {});
        const gone = () => {
            if (instance !== child) return;
            child = null;
            setState(simple('unsupported'));
        };
        instance.once('error', gone);
        instance.once('exit', gone);
    };

    ipcMain.handle('self-audio-tap-set-active', createSenderGuardedHandler({
        channel: 'self-audio-tap-set-active',
        isTrusted: isTrustedSender,
        handler: (_event, active) => {
            if (active === true) start();
            else stop();
            return last;
        },
    }));
    ipcMain.handle('self-audio-tap-status', createSenderGuardedHandler({
        channel: 'self-audio-tap-status',
        isTrusted: isTrustedSender,
        handler: () => ({ supported: isSupported(), ...last }),
    }));

    return { stop, isRunning: () => child !== null };
}

module.exports = { registerSelfAudioTap, createFrameReader, parseState };
