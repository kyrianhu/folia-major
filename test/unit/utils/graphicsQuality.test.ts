import { describe, expect, it } from 'vitest';
import {
    GRAPHICS_CHOICES, GRAPHICS_DETAIL_IDS, GRAPHICS_PRESET_IDS, GRAPHICS_PRESETS, matchGraphicsPreset, normalizeGraphicsDetail, STYLE_GRAPHICS_DETAIL,
} from '../../../src/utils/graphicsQuality';
import { ADAPTIVE_FLOOR, createAdaptiveState, stepAdaptive } from '../../../src/utils/adaptiveResolution';
import { effectiveFrameIntervalMs } from '../../../src/utils/frameRateLimiter';
import { LYRIC_RENDER_SCALES, nearestLyricRenderScale } from '../../../src/utils/lyricRenderQuality';

// test/unit/utils/graphicsQuality.test.ts
// 画质档位与细项的读写、动态分辨率的升降、帧率上限实际画到多少。

describe('the overall level', () => {
    it.each(GRAPHICS_PRESET_IDS)('recognises %s, and any single change makes it custom', id => {
        const preset = GRAPHICS_PRESETS[id];
        expect(matchGraphicsPreset(preset)).toBe(id);
        for (const detail of GRAPHICS_DETAIL_IDS) {
            const other = GRAPHICS_CHOICES[detail].find(choice => choice !== preset.detail[detail]);
            expect(matchGraphicsPreset({ ...preset, detail: { ...preset.detail, [detail]: other } }), detail).toBe('custom');
        }
        expect(matchGraphicsPreset({ ...preset, frameRate: 48 })).toBe('custom');
    });

    it('leaves everything to the styles at the standard level', () => {
        expect(GRAPHICS_PRESETS.standard).toEqual({ frameRate: 'off', render: { scale: 1, antialias: 'auto' }, detail: STYLE_GRAPHICS_DETAIL });
    });

    it('reads a stored detail, whatever it holds', () => {
        expect(normalizeGraphicsDetail({ particles: 'low', glow: 'nope', extra: 1 })).toEqual({ ...STYLE_GRAPHICS_DETAIL, particles: 'low' });
        expect(normalizeGraphicsDetail(null)).toEqual(STYLE_GRAPHICS_DETAIL);
        expect(normalizeGraphicsDetail('x')).toEqual(STYLE_GRAPHICS_DETAIL);
    });
});

describe('dynamic resolution', () => {
    const run = (fps: (scale: number) => number, checks: number, ceiling: typeof LYRIC_RENDER_SCALES[number] = 1) => {
        let state = createAdaptiveState(ceiling);
        const seen = [state.scale];
        for (let index = 0; index < checks; index += 1) {
            state = stepAdaptive(state, fps(state.scale), 60, ceiling);
            seen.push(state.scale);
        }
        return { state, seen };
    };

    it('stays where it is while the frame rate is met', () => expect(run(() => 60, 40).seen.every(scale => scale === 1)).toBe(true));
    it('does not react to a single slow check', () => {
        let state = createAdaptiveState(1);
        state = stepAdaptive(state, 30, 60, 1);
        state = stepAdaptive(state, 60, 60, 1);
        expect(stepAdaptive(state, 30, 60, 1).scale).toBe(1);
    });
    it('goes down to its floor and no further', () => expect(run(() => 20, 60).state.scale).toBe(ADAPTIVE_FLOOR));
    it('settles at what the machine can draw, trying higher ever more rarely', () => {
        const { seen } = run(scale => (scale > 0.75 ? 40 : 60), 400);
        const climbs = seen.flatMap((scale, index) => (index > 0 && scale > seen[index - 1] ? [index] : []));
        expect(seen.slice(-40).filter(scale => scale === 0.75).length).toBeGreaterThan(30);
        expect(climbs.length).toBeLessThan(12);
        expect(climbs.at(-1)! - climbs.at(-2)!).toBeGreaterThan(climbs[1] - climbs[0]);
    });
    it('comes back up when the load goes away, never above the chosen resolution', () => {
        let state = createAdaptiveState(1);
        for (let index = 0; index < 20; index += 1) state = stepAdaptive(state, 20, 60, 1);
        expect(state.scale).toBeLessThan(1);
        for (let index = 0; index < 400; index += 1) state = stepAdaptive(state, 60, 60, 1);
        expect(state.scale).toBe(1);
    });
    it('follows a ceiling that was lowered, below the floor too', () => {
        expect(stepAdaptive(createAdaptiveState(1), 60, 60, 0.75).scale).toBe(0.75);
        expect(run(() => 10, 20, 0.35).state.scale).toBe(0.35);
    });
});

describe('what a cap and a resolution come to', () => {
    it('draws at a whole number of refreshes', () => {
        const rate = (cap: Parameters<typeof effectiveFrameIntervalMs>[0], refresh: number) => Math.round(1000 / effectiveFrameIntervalMs(cap, 1000 / refresh));
        expect([rate('off', 120), rate(60, 120), rate(40, 120), rate(90, 120), rate(60, 144), rate(240, 60)]).toEqual([120, 60, 40, 60, 48, 60]);
    });
    it('gives mods the nearest level they know', () => {
        const offered = [0.5, 0.75, 1, 1.5, 2] as const;
        expect(LYRIC_RENDER_SCALES.map(scale => nearestLyricRenderScale(scale, offered))).toEqual([0.5, 0.5, 0.75, 0.75, 0.75, 1, 1, 1.5, 1.5, 2]);
    });
});
