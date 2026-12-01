import { useCallback } from 'react';
import { useGraphicsSettingsStore } from '../../../../../stores/useGraphicsSettingsStore';
import { useVisualizerSettingsStore } from '../../../../../stores/useVisualizerSettingsStore';
import { GRAPHICS_PRESETS, matchGraphicsPreset, type GraphicsPresetId } from '../../../../../utils/graphicsQuality';

// src/components/modal/settings/pages/graphics/useGraphicsPreset.ts
// 画质总档位：现在正好是哪一档（动过任何一项就是自定义），换一档就是把那一套写进各自的设置。设置页和控制面板共用。

export const useGraphicsPreset = (): { preset: GraphicsPresetId | 'custom'; choose: (id: GraphicsPresetId) => void } => {
    const detail = useGraphicsSettingsStore(state => state.detail);
    const frameRate = useVisualizerSettingsStore(state => state.visualizerFrameRate);
    const render = useVisualizerSettingsStore(state => state.lyricRenderQuality);
    const choose = useCallback((id: GraphicsPresetId) => {
        const next = GRAPHICS_PRESETS[id];
        const visualizer = useVisualizerSettingsStore.getState();
        visualizer.handleSetVisualizerFrameRate(next.frameRate);
        visualizer.handleSetLyricRenderQuality(next.render);
        useGraphicsSettingsStore.getState().setDetail(next.detail);
    }, []);
    return { preset: matchGraphicsPreset({ frameRate, render, detail }), choose };
};
