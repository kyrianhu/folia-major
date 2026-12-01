import type { LyricRenderScale } from '../types';
import { LYRIC_RENDER_SCALES } from './lyricRenderQuality';

// src/utils/adaptiveResolution.ts
// 动态分辨率（纯函数）：帧率连着两次达不到目标就把画布分辨率降一格，稳了一阵再试着升回一格，不会高过用户选的那一档。
// 屏幕卡着刷新时看不出还有没有余力，只能试：升上去又掉下来，就多等一会儿再试，等待时间翻倍。

/** 不低于这一档：再低字就糊得认不清。 */
export const ADAPTIVE_FLOOR: LyricRenderScale = 0.5;
/** 达到目标的这么多成算跟得上；低于这么多成算跟不上。 */
const KEEPS_UP = 0.95;
const FALLS_BEHIND = 0.88;
/** 连着几次跟不上才降（一次卡顿不算）。 */
const SLOW_CHECKS = 2;
/** 跟得上多少次检查以后试着升一格；升错了翻倍，最多这么多。 */
const FIRST_WAIT = 8;
const MAX_WAIT = 64;
/** 升上去以后这么多次检查之内又掉下来，算升错了。 */
const PROBATION = 4;

export type AdaptiveState = {
    scale: LyricRenderScale;
    slow: number;
    steady: number;
    wait: number;
    /** 刚升过一格，还在观察的检查次数。 */
    probation: number;
};

export const createAdaptiveState = (ceiling: LyricRenderScale): AdaptiveState => ({ scale: ceiling, slow: 0, steady: 0, wait: FIRST_WAIT, probation: 0 });

const step = (scale: LyricRenderScale, by: -1 | 1): LyricRenderScale => (
    LYRIC_RENDER_SCALES.at(Math.max(0, LYRIC_RENDER_SCALES.indexOf(scale) + by)) ?? scale
);

/** 一次检查：这段时间画了多少帧每秒、想要多少。 */
export const stepAdaptive = (state: AdaptiveState, fps: number, target: number, ceiling: LyricRenderScale): AdaptiveState => {
    const floor = Math.min(ADAPTIVE_FLOOR, ceiling) as LyricRenderScale;
    // 用户把上限调低了：先落到上限以内。
    if (state.scale > ceiling) return createAdaptiveState(ceiling);
    const ratio = target > 0 ? fps / target : 1;
    if (ratio < FALLS_BEHIND) {
        const slow = state.slow + 1;
        const steady = 0;
        if (slow < SLOW_CHECKS || state.scale <= floor) return { ...state, slow: Math.min(slow, SLOW_CHECKS), steady };
        const failedClimb = state.probation > 0;
        return { scale: step(state.scale, -1), slow: 0, steady, wait: failedClimb ? Math.min(MAX_WAIT, state.wait * 2) : state.wait, probation: 0 };
    }
    const probation = Math.max(0, state.probation - 1);
    if (ratio < KEEPS_UP) return { ...state, slow: 0, steady: 0, probation };
    const steady = state.steady + 1;
    if (steady < state.wait || state.scale >= ceiling) return { ...state, slow: 0, steady: Math.min(steady, state.wait), probation };
    return { scale: step(state.scale, 1), slow: 0, steady: 0, wait: state.wait, probation: PROBATION };
};
