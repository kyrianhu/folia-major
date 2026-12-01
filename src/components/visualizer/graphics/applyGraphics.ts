import type { VisualizerBackgroundConfig } from '../backgrounds/definition';
import { getVisualizerTuning } from '../tuningRegistry';
import { isStyleGraphicsDetail, type GraphicsDetail } from '../../../utils/graphicsQuality';
import { GRAPHICS_RULES } from './graphicsRules';

// src/components/visualizer/graphics/applyGraphics.ts
// 把画质细项压到主窗口要画的参数上。只在主窗口的渲染模型里用（useVisualizerRendererModel）：设置里的样张、视频导出、OBS 页面
// 画的都是样式原来的参数。没有要改的就回原来那个对象：渲染器按引用判断参数变没变。

/** 参数对象 → 上一次用哪套细项算出来的什么。 */
const kept = new WeakMap<object, { detail: GraphicsDetail; tuning: object }>();

export const applyGraphicsToTuning = (mode: string, tuning: object, detail: GraphicsDetail): object => {
    const rule = GRAPHICS_RULES[mode];
    if (!rule || isStyleGraphicsDetail(detail)) return tuning;
    const known = kept.get(tuning);
    if (known?.detail === detail) return known.tuning;
    const patch = rule.patch(tuning, detail);
    const merge = getVisualizerTuning(mode)?.storage?.merge;
    const next = Object.keys(patch).length === 0 ? tuning : merge ? merge(tuning, patch) as object : { ...tuning, ...patch };
    kept.set(tuning, { detail, tuning: next });
    return next;
};

/** 一整包参数。一个都没变时回原来那一包。 */
export const applyGraphicsToTunings = <T extends object>(tunings: T, detail: GraphicsDetail): T => {
    if (isStyleGraphicsDetail(detail)) return tunings;
    const entries = Object.entries(tunings as Record<string, object>);
    const next = entries.map(([mode, tuning]) => [mode, applyGraphicsToTuning(mode, tuning, detail)] as const);
    return next.some(([, tuning], index) => tuning !== entries[index][1]) ? Object.fromEntries(next) as T : tunings;
};

/** 背景：省的时候停住不动，再省连几何图形也不画。 */
export const applyGraphicsToBackground = (background: VisualizerBackgroundConfig, detail: GraphicsDetail): VisualizerBackgroundConfig => (
    detail.background === 'off'
        ? { ...background, common: { ...background.common, disableGeometricBackground: true } }
        : background
);
