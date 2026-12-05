import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGraphicsSettingsStore } from '../../../stores/useGraphicsSettingsStore';
import { useVisualizerSettingsStore } from '../../../stores/useVisualizerSettingsStore';
import { createAdaptiveState, stepAdaptive, type AdaptiveState } from '../../../utils/adaptiveResolution';
import { effectiveFrameIntervalMs, effectiveVisualizerFrameRate } from '../../../utils/frameRateLimiter';
import { formatLyricRenderScale } from '../../../utils/lyricRenderQuality';
import { measureDisplayRefresh } from './displayRefresh';

// src/components/visualizer/graphics/PlayerPerformance.tsx
// 播放页上数帧的那一个：左下角的帧率显示，和动态分辨率的检查。两样都没开、或者不在播放页时一帧也不数。

const METER_MS = 500;
const ADAPTIVE_MS = 1500;
/** 比这长的间隔不是掉帧，是窗口藏起来又回来。 */
const GAP_MS = 250;

type Reading = { fps: number; low: number; ms: number };

const readingOf = (intervals: readonly number[]): Reading => {
    const total = intervals.reduce((sum, interval) => sum + interval, 0);
    const slowest = [...intervals].sort((left, right) => right - left).slice(0, Math.max(1, Math.floor(intervals.length * 0.05)));
    const slow = slowest.reduce((sum, interval) => sum + interval, 0) / slowest.length;
    return { fps: (intervals.length * 1000) / total, low: 1000 / slow, ms: total / intervals.length };
};

const PlayerPerformance: React.FC<{ active: boolean; paused: boolean }> = ({ active, paused }) => {
    const { t } = useTranslation();
    const showMeter = useGraphicsSettingsStore(state => state.fpsMeter);
    const adaptive = useGraphicsSettingsStore(state => state.adaptiveResolution);
    const target = useGraphicsSettingsStore(state => state.adaptiveTarget);
    const adaptiveScale = useGraphicsSettingsStore(state => state.adaptiveScale);
    const ceiling = useVisualizerSettingsStore(state => state.lyricRenderQuality.scale);
    // 实际生效的上限（安卓上「不限制」是 60）：动态分辨率按它定目标，不去追 120Hz 屏的 120 帧。
    const frameRate = effectiveVisualizerFrameRate(useVisualizerSettingsStore(state => state.visualizerFrameRate));
    const mode = useVisualizerSettingsStore(state => state.visualizerMode);
    // 町景自己会按帧时降画质：它开着时两边一起降会互相打架，让它自己来。
    const styleAdapts = useVisualizerSettingsStore(state => mode === 'machi' && state.machiTuning.quality.adaptive);
    const [refreshMs, setRefreshMs] = useState<number | null>(null);
    const [reading, setReading] = useState<Reading | null>(null);
    const adapts = adaptive && !styleAdapts;
    const counts = active && (showMeter || adapts);
    const stateRef = useRef<AdaptiveState>(createAdaptiveState(ceiling));

    useEffect(() => (counts ? measureDisplayRefresh(setRefreshMs) : undefined), [counts]);

    // 换了样式、上限：从上限重新来。
    useEffect(() => {
        stateRef.current = createAdaptiveState(ceiling);
        useGraphicsSettingsStore.getState().setAdaptiveScale(null);
    }, [ceiling, mode, adapts]);
    useEffect(() => () => useGraphicsSettingsStore.getState().setAdaptiveScale(null), []);

    // 模组画的样式自己管画布：实际的分辨率倍数与帧率上限写在根元素上，它们读得到（动态分辨率压着时就是压到的那一档）。
    useEffect(() => {
        const root = document.documentElement.style;
        root.setProperty('--lyric-render-scale', String(adaptiveScale ?? ceiling));
        root.setProperty('--lyric-frame-rate', frameRate === 'off' ? '0' : String(frameRate));
        return () => {
            root.removeProperty('--lyric-render-scale');
            root.removeProperty('--lyric-frame-rate');
        };
    }, [adaptiveScale, ceiling, frameRate]);

    useEffect(() => {
        if (!counts) return undefined;
        let frame = 0;
        let last = 0;
        let meter: number[] = [];
        let meterMs = 0;
        let check: number[] = [];
        let checkMs = 0;
        const wanted = target === 'auto'
            ? refreshMs === null ? null : 1000 / effectiveFrameIntervalMs(frameRate, refreshMs)
            : Math.min(target, refreshMs === null ? target : 1000 / effectiveFrameIntervalMs(frameRate, refreshMs));
        const tick = (now: number) => {
            frame = window.requestAnimationFrame(tick);
            const interval = last > 0 ? now - last : 0;
            last = now;
            if (interval <= 0) return;
            if (interval > GAP_MS) {
                meter = [];
                meterMs = 0;
                check = [];
                checkMs = 0;
                return;
            }
            if (showMeter) {
                meter.push(interval);
                meterMs += interval;
                if (meterMs >= METER_MS) {
                    setReading(readingOf(meter));
                    meter = [];
                    meterMs = 0;
                }
            }
            if (!adapts || paused || wanted === null) return;
            check.push(interval);
            checkMs += interval;
            if (checkMs < ADAPTIVE_MS) return;
            const next = stepAdaptive(stateRef.current, (check.length * 1000) / checkMs, wanted, ceiling);
            check = [];
            checkMs = 0;
            if (next.scale !== stateRef.current.scale) {
                console.info('[Graphics] dynamic resolution', { from: stateRef.current.scale, to: next.scale, target: Math.round(wanted) });
                useGraphicsSettingsStore.getState().setAdaptiveScale(next.scale < ceiling ? next.scale : null);
            }
            stateRef.current = next;
        };
        frame = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(frame);
    }, [adapts, ceiling, counts, frameRate, paused, refreshMs, showMeter, target]);

    if (!active || !showMeter || !reading) return null;
    return (
        <div
            data-fps-meter
            aria-hidden
            className="pointer-events-none absolute bottom-3 left-3 z-[60] rounded-lg bg-black/55 px-2.5 py-1.5 font-mono text-[11px] leading-4 tabular-nums text-white"
        >
            <div className="text-[13px] font-semibold">{`${Math.round(reading.fps)} FPS`}</div>
            <div className="opacity-75">{t('options.fpsMeterLow', { low: Math.round(reading.low), ms: reading.ms.toFixed(1) })}</div>
            <div className="opacity-75">{t('options.fpsMeterScale', { scale: formatLyricRenderScale(adaptiveScale ?? ceiling) })}</div>
        </div>
    );
};

export default PlayerPerformance;
