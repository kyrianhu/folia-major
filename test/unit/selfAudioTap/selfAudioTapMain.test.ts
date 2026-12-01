import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createFrameReader, parseState, registerSelfAudioTap } from '../../../electron/selfAudioTap/selfAudioTap.cjs';

// test/unit/selfAudioTap/selfAudioTapMain.test.ts
// 采集助手的主进程这一半：帧怎么拆、只认主窗口、起停、PCM 只转给主窗口、助手自己退了不重启。

const frame = (type: number, payload: Buffer | string) => {
    const body = Buffer.from(payload);
    const head = Buffer.alloc(5);
    head.writeUInt32LE(body.length, 0);
    head[4] = type;
    return Buffer.concat([head, body]);
};

const setup = ({ platform = 'darwin', exists = true } = {}) => {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const sent: [string, unknown][] = [];
    const children: ReturnType<typeof makeChild>[] = [];
    const makeChild = () => Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stdin: Object.assign(new EventEmitter(), { end: vi.fn() }),
        kill: vi.fn(),
    });
    const spawn = vi.fn(() => {
        const child = makeChild();
        children.push(child);
        return child;
    });
    const tap = registerSelfAudioTap({
        ipcMain: { handle: (channel: string, handler: never) => handlers.set(channel, handler) },
        isTrustedSender: (event: { trusted?: boolean }) => event.trusted === true,
        executablePath: () => '/app/FoliaAudioTap',
        getMainWindow: () => ({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push([channel, payload]) } }),
        platform,
        ownPid: 4321,
        existsSync: () => exists,
        spawn,
        logInfo: () => {},
        logWarn: () => {},
    } as never);
    const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({ trusted: true }, ...args);
    return { tap, handlers, sent, children, spawn, call };
};

describe('createFrameReader', () => {
    it('puts frames together however the bytes arrive, and refuses a length that cannot be', () => {
        const got: [number, string][] = [];
        const read = createFrameReader((type: number, payload: Buffer) => got.push([type, payload.toString()]));
        const bytes = Buffer.concat([frame(0, '{}'), frame(1, 'abcd'), frame(1, '')]);
        for (const byte of bytes) expect(read(Buffer.from([byte]))).toBe(true);
        expect(got).toEqual([[0, '{}'], [1, 'abcd'], [1, '']]);
        expect(read(Buffer.from([255, 255, 255, 127, 1]))).toBe(false);
    });
});

describe('parseState', () => {
    it('takes the states it knows, with fields of the right kind only', () => {
        expect(parseState(Buffer.from('{"state":"running","sampleRate":48000}'))).toEqual({ state: 'running', sampleRate: 48000, stage: null, code: null });
        expect(parseState(Buffer.from('{"state":"failed","stage":"tap","code":-4}'))).toMatchObject({ stage: 'tap', code: -4 });
        expect(parseState(Buffer.from('{"state":"running","sampleRate":1}'))).toMatchObject({ sampleRate: null });
        expect(parseState(Buffer.from('{"state":"other"}'))).toBeNull();
        expect(parseState(Buffer.from('nope'))).toBeNull();
    });
});

describe('registerSelfAudioTap', () => {
    it('answers the main window only', () => {
        const { handlers } = setup();
        for (const handler of handlers.values()) expect(() => handler({ trusted: false }, true)).toThrow(/Untrusted/);
    });

    it('starts the helper once, passes the sound on and stops it', () => {
        const { call, children, sent, spawn, tap } = setup();
        call('self-audio-tap-set-active', true);
        call('self-audio-tap-set-active', true);
        expect(spawn).toHaveBeenCalledTimes(1);
        children[0].stdout.emit('data', Buffer.concat([frame(0, '{"state":"running","sampleRate":44100}'), frame(1, Buffer.from([1, 2, 3, 4]))]));
        expect(sent).toEqual([
            ['self-audio-tap:state', { state: 'running', sampleRate: 44100, stage: null, code: null }],
            ['self-audio-tap:chunk', new Uint8Array([1, 2, 3, 4])],
        ]);
        call('self-audio-tap-set-active', false);
        expect(children[0].stdin.end).toHaveBeenCalled();
        expect(tap.isRunning()).toBe(false);
        // A chunk still on its way from the stopped helper goes nowhere.
        const before = sent.length;
        children[0].stdout.emit('data', frame(1, Buffer.from([9, 9])));
        expect(sent).toHaveLength(before);
        children[0].emit('exit');
    });

    it('does not start the helper again by itself once it went', () => {
        const { call, children, sent, spawn } = setup();
        call('self-audio-tap-set-active', true);
        children[0].emit('exit');
        expect(sent.at(-1)).toEqual(['self-audio-tap:state', { state: 'unsupported', sampleRate: null, stage: null, code: null }]);
        expect(spawn).toHaveBeenCalledTimes(1);
    });

    it('tells the Windows helper whose sound it is to hear, and opens no console window', () => {
        const { call, spawn } = setup({ platform: 'win32' });
        expect(call('self-audio-tap-status')).toMatchObject({ supported: true });
        call('self-audio-tap-set-active', true);
        expect(spawn).toHaveBeenCalledWith('/app/FoliaAudioTap', ['4321'], expect.objectContaining({ windowsHide: true }));
    });

    it('gives the macOS helper no arguments: it finds its own processes', () => {
        const { call, spawn } = setup();
        call('self-audio-tap-set-active', true);
        expect(spawn).toHaveBeenCalledWith('/app/FoliaAudioTap', [], expect.anything());
    });

    it('starts nothing on another system, or without the helper', () => {
        for (const options of [{ platform: 'linux' }, { exists: false }, { platform: 'win32', exists: false }]) {
            const { call, spawn } = setup(options);
            expect(call('self-audio-tap-status')).toMatchObject({ supported: false });
            expect(call('self-audio-tap-set-active', true)).toMatchObject({ state: 'unsupported' });
            expect(spawn).not.toHaveBeenCalled();
        }
    });

    it('stops a helper whose frames cannot be read', () => {
        const { call, children, tap } = setup();
        call('self-audio-tap-set-active', true);
        children[0].stdout.emit('data', Buffer.from([255, 255, 255, 255, 1]));
        expect(tap.isRunning()).toBe(false);
        children[0].emit('exit');
    });
});
