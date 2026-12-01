import { cancelUncappedAnimationFrame, requestUncappedAnimationFrame } from '../../../utils/frameRateLimiter';

// src/components/visualizer/graphics/displayRefresh.ts
// 这块屏幕多久刷新一次（毫秒）：数几十帧显示帧的间隔，取较快那一成（偶尔的卡顿只会让间隔变长）。

const SAMPLES = 40;
const FALLBACK_MS = 1000 / 60;

/** 数一遍；回的是取消。 */
export const measureDisplayRefresh = (onMeasured: (refreshMs: number) => void): (() => void) => {
    const intervals: number[] = [];
    let last = 0;
    let handle = 0;
    const tick = (now: number) => {
        if (last > 0) intervals.push(now - last);
        last = now;
        if (intervals.length < SAMPLES) {
            handle = requestUncappedAnimationFrame(tick);
            return;
        }
        intervals.sort((left, right) => left - right);
        const fast = intervals[Math.floor(intervals.length * 0.1)];
        onMeasured(fast >= 2 && fast <= 100 ? fast : FALLBACK_MS);
    };
    handle = requestUncappedAnimationFrame(tick);
    return () => cancelUncappedAnimationFrame(handle);
};
