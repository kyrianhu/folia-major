import { create } from 'zustand';
import { extendBeatFxEvents, getBeatFxEvents, getBeatFxHeard } from '../beatFx/beatFxLive';
import { createByteSpectrum } from './byteSpectrum';
import { createLiveBeatTracker, type LiveBeatEstimate } from './liveBeatTracker';

// src/services/selfAudioTap/selfAudioTap.ts
// 采来的声音在渲染端怎么用：频谱给画面的频段和音量（usePlaybackVisualizerBridge），拍子给节拍时钟。
// 声音只在内存里过一遍，不存不发。开不开由 useSelfAudioTap 按设置和播放路线决定。

/** 这么久没有新的一段，就当没在出声：画面回到自己的呼吸。 */
const STALE_MS = 400;
/** 节拍时钟里留多久以前的拍子（秒）：烟花这类画面按播放时间回头看它们。 */
const KEEP_PAST_SEC = 60;
/** 列表排到这么久以后，就是模型分析过的整首（边听边找的最多排十几秒）。 */
const WHOLE_LIST_AHEAD_SEC = 15;

type TapState = SelfAudioTapBridgeState;
type Store = { state: TapState['state']; supported: boolean };
export const useSelfAudioTapStore = create<Store>(() => ({ state: 'off', supported: false }));

const spectrum = createByteSpectrum();
const beats = createLiveBeatTracker();
let sampleRate = 48000;
let lastChunkAt = -Infinity;
let installed = false;
let active = false;
let beatTrackKey: string | null = null;

const api = () => (typeof window === 'undefined' ? undefined : window.electron?.selfAudioTap);

/**
 * 把估出来的拍子接到节拍时钟里：现在以前的照旧，以后的换成这次预测的。换了歌、没在听就不写。
 * 有模型分析过的整首节拍时不插手（那样的列表一直排到歌尾）。
 */
export const applyLiveBeats = (estimate: LiveBeatEstimate) => {
    const { key, time } = getBeatFxHeard();
    if (!key || time === null) return;
    const existing = getBeatFxEvents();
    if (key !== beatTrackKey && existing.length > 0) return;
    if ((existing.at(-1)?.t ?? 0) > time + WHOLE_LIST_AHEAD_SEC) return;
    beatTrackKey = key;
    const half = estimate.periodSec / 2;
    const past = existing.filter(event => event.t <= time && event.t > time - KEEP_PAST_SEC);
    const lastPast = past.at(-1)?.t ?? -Infinity;
    const future = estimate.upcoming
        .map(({ inSec, downbeat }) => ({ t: time + inSec, kind: downbeat ? 'downbeat' as const : 'beat' as const }))
        // 刚响过的那一拍不再响一次。
        .filter(event => event.t - lastPast > half);
    extendBeatFxEvents(key, [...past, ...future], estimate.periodSec);
};

const onChunk = (chunk: Uint8Array) => {
    if (!active) return;
    // 结构化克隆来的字节不一定按 2 对齐。
    const bytes = chunk.byteOffset % 2 === 0 ? chunk : chunk.slice();
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    lastChunkAt = performance.now();
    spectrum.push(samples);
    const { key } = getBeatFxHeard();
    if (key !== beatTrackKey && beatTrackKey !== null) {
        // 换了歌：上一首的速度不带过来。
        beats.reset();
        beatTrackKey = null;
    }
    const estimate = beats.push(samples, sampleRate);
    if (estimate) applyLiveBeats(estimate);
};

const onState = (next: TapState) => {
    if (next.sampleRate) sampleRate = next.sampleRate;
    useSelfAudioTapStore.setState({ state: next.state });
};

/** 挂一次：听主进程的推送，问一句有没有助手。 */
export const installSelfAudioTap = () => {
    const bridge = api();
    if (installed || !bridge) return;
    installed = true;
    bridge.onChunk(onChunk);
    bridge.onState(onState);
    bridge.getStatus().then(
        ({ supported, ...state }) => {
            useSelfAudioTapStore.setState({ supported });
            onState(state);
        },
        (error: unknown) => console.warn('[SelfAudioTap] status could not be read', error),
    );
};

/** 开或关采集；没有助手时什么都不做。 */
export const setSelfAudioTapActive = (next: boolean) => {
    if (active === next) return;
    active = next;
    if (!next) {
        spectrum.reset();
        beats.reset();
        beatTrackKey = null;
        lastChunkAt = -Infinity;
    }
    api()?.setActive(next).then(onState, (error: unknown) => console.warn('[SelfAudioTap] could not be switched', error));
};

/** 采来的频谱（1024 格，0 到 255）；没在采、或采到的是静音很久了，答 null。 */
export const readSelfAudioSpectrum = (): Uint8Array<ArrayBuffer> | null => (
    active && performance.now() - lastChunkAt <= STALE_MS ? spectrum.read() : null
);

/** 节拍时钟要不要按播放位置走：正有采来的声音。 */
export const isSelfAudioHeard = (): boolean => active && performance.now() - lastChunkAt <= STALE_MS;
