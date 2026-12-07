// src/utils/frameRateLimiter.ts
// Shared helpers and global RAF gate for optional visualizer frame throttling.

import type { VisualizerFrameRate } from '../types';
import { IS_ANDROID_WEBVIEW } from './platform';

type AnimationFrameCallback = FrameRequestCallback;
type RequestAnimationFrameFn = (callback: AnimationFrameCallback) => number;
type CancelAnimationFrameFn = (handle: number) => void;

type FrameRateLimitedRaf = {
    requestAnimationFrame: RequestAnimationFrameFn;
    cancelAnimationFrame: CancelAnimationFrameFn;
    setFrameRate: (frameRate: VisualizerFrameRate) => void;
    getFrameRate: () => VisualizerFrameRate;
};

type WindowWithVisualizerFrameRateLimiter = Window & {
    __foliaNativeRequestAnimationFrame?: RequestAnimationFrameFn;
    __foliaNativeCancelAnimationFrame?: CancelAnimationFrameFn;
};

export const VISUALIZER_FRAME_RATE_OPTIONS = [30, 40, 48, 60, 75, 90, 100, 120, 144, 165, 240] as const satisfies VisualizerFrameRate[];
export const VISUALIZER_FRAME_RATE_STORAGE_KEY = 'visualizer_frame_rate';
const FRAME_INTERVAL_TOLERANCE_MS = 1;

export const isVisualizerFrameRate = (value: unknown): value is VisualizerFrameRate => (
    value === 'off' || (VISUALIZER_FRAME_RATE_OPTIONS as readonly unknown[]).includes(value)
);

export const parseVisualizerFrameRate = (value: string | null): VisualizerFrameRate => {
    if (value === 'off' || value === 'auto' || value === null) {
        return 'off';
    }

    const parsed = Number(value);
    return isVisualizerFrameRate(parsed) ? parsed : 'off';
};

/**
 * The frame interval a cap really draws at on a display of `refreshMs`, ms: a frame goes once at least
 * 1000/cap - 1 ms have passed, so where the refresh does not divide the cap the cadence is a whole number of
 * refreshes - 60 on 144 Hz draws every third one, 48 fps. Uncapped it is the refresh itself.
 */
export const effectiveFrameIntervalMs = (frameRate: VisualizerFrameRate, refreshMs: number): number => {
    if (frameRate === 'off') return refreshMs;
    const refreshes = Math.max(1, Math.ceil((1000 / frameRate - FRAME_INTERVAL_TOLERANCE_MS) / refreshMs - 1e-6));
    return refreshes * refreshMs;
};

// Decides whether a RAF tick should run under the configured FPS cap.
export const shouldProcessFrameAtRate = (
    timestampMs: number,
    lastProcessedTimestampMs: number,
    frameRate: VisualizerFrameRate,
) => {
    if (frameRate === 'off') {
        return true;
    }

    const intervalMs = 1000 / frameRate - FRAME_INTERVAL_TOLERANCE_MS;
    return lastProcessedTimestampMs === 0 || timestampMs - lastProcessedTimestampMs >= intervalMs;
};

const reportAnimationFrameCallbackError = (error: unknown) => {
    console.error('Error in requestAnimationFrame callback:', error);
    setTimeout(() => {
        throw error;
    }, 0);
};

// Creates a shared RAF queue so every callback scheduled for an allowed frame flushes together.
export const createFrameRateLimitedRaf = (
    nativeRequestAnimationFrame: RequestAnimationFrameFn,
    nativeCancelAnimationFrame: CancelAnimationFrameFn,
    initialFrameRate: VisualizerFrameRate = 60,
): FrameRateLimitedRaf => {
    let frameRate = initialFrameRate;
    let nextHandle = 1;
    let nativeFrameHandle: number | null = null;
    let lastProcessedTimestamp = 0;
    const callbacks = new Map<number, AnimationFrameCallback>();

    const scheduleNativeFrame = () => {
        if (nativeFrameHandle !== null || callbacks.size === 0) {
            return;
        }

        nativeFrameHandle = nativeRequestAnimationFrame(processNativeFrame);
    };

    const processNativeFrame = (timestamp: number) => {
        nativeFrameHandle = null;

        if (!shouldProcessFrameAtRate(timestamp, lastProcessedTimestamp, frameRate)) {
            scheduleNativeFrame();
            return;
        }

        lastProcessedTimestamp = timestamp;
        const frameHandles = Array.from(callbacks.keys());

        for (const handle of frameHandles) {
            // Match native RAF: an earlier callback may cancel a later one in the same frame.
            const callback = callbacks.get(handle);
            if (!callback) continue;
            callbacks.delete(handle);
            try {
                callback(timestamp);
            } catch (error) {
                reportAnimationFrameCallbackError(error);
            }
        }

        scheduleNativeFrame();
    };

    return {
        requestAnimationFrame: (callback) => {
            const handle = nextHandle;
            nextHandle += 1;
            callbacks.set(handle, callback);
            scheduleNativeFrame();
            return handle;
        },
        cancelAnimationFrame: (handle) => {
            callbacks.delete(handle);
            if (callbacks.size === 0 && nativeFrameHandle !== null) {
                nativeCancelAnimationFrame(nativeFrameHandle);
                nativeFrameHandle = null;
            }
        },
        setFrameRate: (nextFrameRate) => {
            frameRate = nextFrameRate;
            lastProcessedTimestamp = 0;

            if (nativeFrameHandle !== null) {
                nativeCancelAnimationFrame(nativeFrameHandle);
                nativeFrameHandle = null;
            }
            scheduleNativeFrame();
        },
        getFrameRate: () => frameRate,
    };
};

/**
 * 个人版（安卓）：「不限制」就是不限制，跟着屏幕刷新率画（一加 15 上是 120）。
 *
 * 以前安卓把「不限制」当 60 帧：想的是歌词动画 / 可视化不必跟着 120 帧画。可实测（一加 15，ColorOS）系统的刷新率
 * 调度是看 App 实际出帧的节奏的——可视化一直以 60 帧出画面，系统就把整块屏切到 60Hz 的省电档，播放页的展开、
 * 收起、拖动、歌词滚动全被拖到 60 帧，界面动画自己的 120 帧（framer-motion 拿的是原生 requestAnimationFrame）
 * 也没用。想省电的人在设置里自己选 60 / 30。
 */
export const ANDROID_UNCAPPED_VISUALIZER_FPS: VisualizerFrameRate = 'off';

/** 实际生效的上限：用的人选了几帧就是几帧，「不限制」是不限制（安卓也一样）。 */
export const effectiveVisualizerFrameRate = (frameRate: VisualizerFrameRate): VisualizerFrameRate => (
    IS_ANDROID_WEBVIEW && frameRate === 'off' ? ANDROID_UNCAPPED_VISUALIZER_FPS : frameRate
);

let installedLimiter: FrameRateLimitedRaf | null = null;

/** 当前生效的全局上限；没有装限幅器时是 'off'（不限制）。 */
export const getGlobalVisualizerFrameRate = (): VisualizerFrameRate => installedLimiter?.getFrameRate() ?? 'off';

export const setGlobalVisualizerFrameRate = (requestedFrameRate: VisualizerFrameRate) => {
    if (typeof window === 'undefined') {
        return;
    }
    const frameRate = effectiveVisualizerFrameRate(requestedFrameRate);

    if (frameRate === 'off') {
        restoreGlobalVisualizerFrameRateLimiter();
        return;
    }

    if (!installedLimiter) {
        installGlobalVisualizerFrameRateLimiter(frameRate);
        return;
    }

    installedLimiter.setFrameRate(frameRate);
};

// Asks for the display's next frame, past the cap. For work that has to land in the same frame as
// something the cap does not hold back: a library that took `requestAnimationFrame` before the cap
// was switched on (framer-motion does, when its module loads) keeps running on every display frame.
export const requestUncappedAnimationFrame = (callback: AnimationFrameCallback): number => {
    const frameWindow = window as WindowWithVisualizerFrameRateLimiter;
    return (frameWindow.__foliaNativeRequestAnimationFrame ?? window.requestAnimationFrame).call(window, callback);
};

// Cancels a frame asked for with `requestUncappedAnimationFrame`.
export const cancelUncappedAnimationFrame = (handle: number) => {
    const frameWindow = window as WindowWithVisualizerFrameRateLimiter;
    (frameWindow.__foliaNativeCancelAnimationFrame ?? window.cancelAnimationFrame).call(window, handle);
};

export const restoreGlobalVisualizerFrameRateLimiter = () => {
    if (typeof window === 'undefined') {
        return;
    }

    const frameWindow = window as WindowWithVisualizerFrameRateLimiter;
    if (frameWindow.__foliaNativeRequestAnimationFrame) {
        window.requestAnimationFrame = frameWindow.__foliaNativeRequestAnimationFrame;
    }
    if (frameWindow.__foliaNativeCancelAnimationFrame) {
        window.cancelAnimationFrame = frameWindow.__foliaNativeCancelAnimationFrame;
    }
    installedLimiter = null;
};

export const installGlobalVisualizerFrameRateLimiter = (overrideFrameRate?: VisualizerFrameRate) => {
    if (typeof window === 'undefined') {
        return;
    }

    const initialFrameRate = overrideFrameRate
        ?? parseVisualizerFrameRate(window.localStorage.getItem(VISUALIZER_FRAME_RATE_STORAGE_KEY));
    // 没设置过就按桌面一致的不限制来：帧率上限是用户自己主动选的省电手段（30/60/90/120），
    // 不是默认值。以前安卓未设置时默认 30，把滚动、转场、歌词动画一起压到 30fps，
    // 用的人只会觉得「锁帧」。
    const effectiveFrameRate = effectiveVisualizerFrameRate(initialFrameRate);
    if (effectiveFrameRate === 'off') {
        restoreGlobalVisualizerFrameRateLimiter();
        return;
    }

    if (installedLimiter) {
        installedLimiter.setFrameRate(effectiveFrameRate);
        return;
    }

    const frameWindow = window as WindowWithVisualizerFrameRateLimiter;
    frameWindow.__foliaNativeRequestAnimationFrame ??= window.requestAnimationFrame;
    frameWindow.__foliaNativeCancelAnimationFrame ??= window.cancelAnimationFrame;
    const nativeRequestAnimationFrame: RequestAnimationFrameFn = (callback) => (
        frameWindow.__foliaNativeRequestAnimationFrame?.call(window, callback) ?? 0
    );
    const nativeCancelAnimationFrame: CancelAnimationFrameFn = (handle) => {
        frameWindow.__foliaNativeCancelAnimationFrame?.call(window, handle);
    };
    installedLimiter = createFrameRateLimitedRaf(nativeRequestAnimationFrame, nativeCancelAnimationFrame, effectiveFrameRate);

    window.requestAnimationFrame = installedLimiter.requestAnimationFrame;
    window.cancelAnimationFrame = installedLimiter.cancelAnimationFrame;
};
