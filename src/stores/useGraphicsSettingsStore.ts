import { create } from 'zustand';
import type { LyricRenderScale } from '../types';
import { setGlowFactor } from '../utils/glowLevel';
import {
    GRAPHICS_AMOUNT_FACTORS, isAdaptiveTarget, isSameGraphicsDetail, normalizeGraphicsDetail, STYLE_GRAPHICS_DETAIL,
    type AdaptiveTarget, type GraphicsDetail,
} from '../utils/graphicsQuality';
import { getStoredBoolean, getStoredString, setStoredBoolean, setStoredString } from './storagePrimitives';
import { IS_ANDROID_WEBVIEW } from '../utils/platform';

// src/stores/useGraphicsSettingsStore.ts
// 画质细项、动态分辨率、帧率显示。总档位不单独存：它就是这些加上帧率上限、画布分辨率与抗锯齿正好对上哪一套
// （utils/graphicsQuality.ts 的 matchGraphicsPreset）。
//
// 不进外观配置的导入导出：画质跟着电脑走，和帧率上限一样（useVisualizerSettingsStore 的 @note）。

const DETAIL_KEY = 'graphics_detail';
const ADAPTIVE_KEY = 'graphics_adaptive_resolution';
const ADAPTIVE_TARGET_KEY = 'graphics_adaptive_target';
const FPS_METER_KEY = 'graphics_fps_meter';

const readDetail = (): GraphicsDetail => {
    try {
        const detail = normalizeGraphicsDetail(JSON.parse(getStoredString(DETAIL_KEY, '{}')));
        return isSameGraphicsDetail(detail, STYLE_GRAPHICS_DETAIL) ? STYLE_GRAPHICS_DETAIL : detail;
    } catch {
        return STYLE_GRAPHICS_DETAIL;
    }
};

const readTarget = (): AdaptiveTarget => {
    const stored = getStoredString(ADAPTIVE_TARGET_KEY, 'auto');
    const value = stored === 'auto' ? stored : Number(stored);
    return isAdaptiveTarget(value) ? value : 'auto';
};

type GraphicsSettings = {
    detail: GraphicsDetail;
    adaptiveResolution: boolean;
    adaptiveTarget: AdaptiveTarget;
    fpsMeter: boolean;
    /** 动态分辨率此刻压到了哪一档；没压着是 null。不存。 */
    adaptiveScale: LyricRenderScale | null;
    setDetail: (patch: Partial<GraphicsDetail>) => void;
    setAdaptiveResolution: (enable: boolean) => void;
    setAdaptiveTarget: (target: AdaptiveTarget) => void;
    setFpsMeter: (enable: boolean) => void;
    setAdaptiveScale: (scale: LyricRenderScale | null) => void;
};

const initialDetail = readDetail();
setGlowFactor(GRAPHICS_AMOUNT_FACTORS[initialDetail.glow]);

export const useGraphicsSettingsStore = create<GraphicsSettings>((set, get) => ({
    detail: initialDetail,
    // 安卓默认开启动态分辨率保护：复杂 WebGL 视觉样式出现掉帧时自动降档保流畅。
    adaptiveResolution: getStoredBoolean(ADAPTIVE_KEY, IS_ANDROID_WEBVIEW),
    adaptiveTarget: readTarget(),
    fpsMeter: getStoredBoolean(FPS_METER_KEY, false),
    adaptiveScale: null,
    setDetail: patch => {
        const next = normalizeGraphicsDetail({ ...get().detail, ...patch });
        if (isSameGraphicsDetail(next, get().detail)) return;
        const detail = isSameGraphicsDetail(next, STYLE_GRAPHICS_DETAIL) ? STYLE_GRAPHICS_DETAIL : next;
        setStoredString(DETAIL_KEY, JSON.stringify(detail));
        setGlowFactor(GRAPHICS_AMOUNT_FACTORS[detail.glow]);
        set({ detail });
    },
    setAdaptiveResolution: adaptiveResolution => {
        setStoredBoolean(ADAPTIVE_KEY, adaptiveResolution);
        set({ adaptiveResolution, ...(adaptiveResolution ? {} : { adaptiveScale: null }) });
    },
    setAdaptiveTarget: adaptiveTarget => {
        setStoredString(ADAPTIVE_TARGET_KEY, String(adaptiveTarget));
        set({ adaptiveTarget });
    },
    setFpsMeter: fpsMeter => {
        setStoredBoolean(FPS_METER_KEY, fpsMeter);
        set({ fpsMeter });
    },
    setAdaptiveScale: adaptiveScale => {
        if (get().adaptiveScale !== adaptiveScale) set({ adaptiveScale });
    },
}));
