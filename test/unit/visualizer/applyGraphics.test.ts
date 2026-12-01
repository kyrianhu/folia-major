import { describe, expect, it } from 'vitest';
import { applyGraphicsToTuning, applyGraphicsToTunings } from '@/components/visualizer/graphics/applyGraphics';
import { GRAPHICS_RULES, modesOfGraphicsDetail } from '@/components/visualizer/graphics/graphicsRules';
import { getVisualizerTuning } from '@/components/visualizer/tuningRegistry';
import { GRAPHICS_CHOICES, GRAPHICS_DETAIL_IDS, GRAPHICS_PRESETS, STYLE_GRAPHICS_DETAIL, type GraphicsDetail, type GraphicsDetailId } from '@/utils/graphicsQuality';

// test/unit/visualizer/applyGraphics.test.ts
// 画质细项压到每个歌词样式上：跟随样式一个字都不改；说影响哪个样式就真的改了它，没说的不碰；结果都在样式自己的范围里；
// 压的是画的那一份，存着的参数不变；重复算拿到同一个对象（渲染器按引用判断）。

const MODES = Object.keys(GRAPHICS_RULES);
/** 把会被压的东西都打开的一份参数：默认关着的开关，压不出变化。 */
const OPEN: Record<string, object> = {
    cadenza: { beamIntensity: 1 },
    pendolo: { enableLineGlow: true, showGearDecor: 'full' },
    sonnet: { postProcessEnabled: true, postProcessRgbShift: 0.5 },
    machi: { motion: true },
    fume: { disableGeometricBackground: false },
    nebbia: { doodle: 0.5, rainHit: 1, bump: 1 },
};
const tuningOf = (mode: string): object => {
    const adapter = getVisualizerTuning(mode)!;
    return adapter.storage!.merge(adapter.defaults, (OPEN[mode] ?? {}) as never) as object;
};
const withDetail = (patch: Partial<GraphicsDetail>): GraphicsDetail => ({ ...STYLE_GRAPHICS_DETAIL, ...patch });
const choicesOf = (id: GraphicsDetailId) => GRAPHICS_CHOICES[id].filter(choice => choice !== 'style');
/** 不经参数、直接画的：规则里列着，参数上看不出来。 */
const DRAWN_DIRECTLY: Record<string, GraphicsDetailId[]> = { classic: ['glow'] };

describe('the graphics detail over a lyric style', () => {
    it.each(MODES)('%s is drawn exactly as it is while everything follows the style', mode => {
        const tuning = tuningOf(mode);
        expect(applyGraphicsToTuning(mode, tuning, STYLE_GRAPHICS_DETAIL)).toBe(tuning);
        expect(applyGraphicsToTuning(mode, tuning, { ...STYLE_GRAPHICS_DETAIL })).toBe(tuning);
    });

    it.each(MODES)('%s changes for exactly the details it says it takes', mode => {
        const rule = GRAPHICS_RULES[mode]!;
        for (const id of GRAPHICS_DETAIL_IDS) {
            const changes = choicesOf(id).some(choice => {
                const tuning = tuningOf(mode);
                return JSON.stringify(applyGraphicsToTuning(mode, tuning, withDetail({ [id]: choice } as Partial<GraphicsDetail>))) !== JSON.stringify(tuning);
            });
            const taken = rule.details.includes(id) && !(DRAWN_DIRECTLY[mode] ?? []).includes(id);
            expect(changes, id).toBe(taken);
        }
    });

    it.each(MODES)('%s stays inside its own limits at every level, and the stored tuning is left alone', mode => {
        const adapter = getVisualizerTuning(mode)!;
        for (const id of GRAPHICS_DETAIL_IDS) {
            for (const choice of choicesOf(id)) {
                const tuning = tuningOf(mode);
                const before = JSON.stringify(tuning);
                const next = applyGraphicsToTuning(mode, tuning, withDetail({ [id]: choice } as Partial<GraphicsDetail>));
                expect(JSON.stringify(tuning)).toBe(before);
                expect(adapter.storage!.merge(next as never, {} as never)).toEqual(next);
            }
        }
    });

    it('hands out the same object for the same tuning and detail', () => {
        const tunings = Object.fromEntries(MODES.map(mode => [mode, tuningOf(mode)]));
        const { detail } = GRAPHICS_PRESETS.saver;
        const first = applyGraphicsToTunings(tunings, detail);
        const second = applyGraphicsToTunings(tunings, detail);
        expect(first).not.toBe(tunings);
        MODES.forEach(mode => expect(second[mode]).toBe(first[mode]));
        expect(applyGraphicsToTunings(tunings, STYLE_GRAPHICS_DETAIL)).toBe(tunings);
    });

    it('never raises a style above what it was set to, below the boosted levels', () => {
        const machi = tuningOf('machi') as { quality: object };
        const off = { ...machi, quality: { ...machi.quality, shadows: 'off', reflections: 'low', glow: false } };
        const low = applyGraphicsToTuning('machi', off, withDetail({ shadows: 'low', reflections: 'low', glow: 'high' })) as typeof off;
        expect(low.quality).toMatchObject({ shadows: 'off', reflections: 'low', glow: false });
        const lumiere = { ...tuningOf('lumiere'), fogOctaves: 3, renderQuality: 'low' };
        expect(applyGraphicsToTuning('lumiere', lumiere, withDetail({ fog: 'medium', effectResolution: 'medium' }))).toMatchObject({ fogOctaves: 3, renderQuality: 'low' });
    });

    it('says where each detail shows', () => {
        for (const id of GRAPHICS_DETAIL_IDS) {
            const modes = modesOfGraphicsDetail(id);
            expect(modes.length > 0, id).toBe(id !== 'background');
            modes.forEach(mode => expect(getVisualizerTuning(mode), mode).toBeDefined());
        }
    });
});
