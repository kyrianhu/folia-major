import type {
    CadenzaTuning, ClassicTuning, DioramaTuning, FumeTuning, LumiereTuning, PendoloTuning, SonnetTuning, TemperaTuning,
} from '../../../types';
import type { HanabiTuning } from '../hanabi/types';
import type { MachiDetailLevel, MachiTuning } from '../machi/types';
import type { MetaphorTuning } from '../metaphor/types';
import type { NebbiaTuning } from '../nebbia/types';
import { GRAPHICS_AMOUNT_FACTORS, type GraphicsDetail, type GraphicsDetailId } from '../../../utils/graphicsQuality';

// src/components/visualizer/graphics/graphicsRules.ts
// 画质细项怎么压到每个歌词样式的参数上：每个样式一条，说它认哪几项，给出要改的那几个字段。只返回改动，没有要改的就是空的；
// 范围由样式自己的 storage.merge 收住（applyGraphics.ts）。「跟随样式」的项一个字段都不碰。

type Rule<T> = {
    /** 认哪几项：设置页据它写「影响哪些样式」。 */
    details: readonly GraphicsDetailId[];
    patch: (tuning: T, detail: GraphicsDetail) => Partial<T>;
};

/** 只收真正要改的字段：乘 1、值没变的都不进补丁。 */
const patchOf = <T extends object>(tuning: T, changes: Partial<T>): Partial<T> => (
    Object.fromEntries(Object.entries(changes).filter(([key, value]) => value !== undefined && value !== (tuning as Record<string, unknown>)[key])) as Partial<T>
);

const times = (value: number, factor: number): number => (factor === 1 ? value : value * factor);
const amount = (level: GraphicsDetail['particles']): number => GRAPHICS_AMOUNT_FACTORS[level];
const part = (level: 'off' | 'low' | 'style'): number => (level === 'off' ? 0 : level === 'low' ? 0.5 : 1);
const postPart = (level: GraphicsDetail['postProcess']): number => (level === 'off' ? 0 : level === 'light' ? 0.5 : 1);

/** 把一档压到不高于选的那一档；选「高」就提到高。 */
const level = (own: MachiDetailLevel, chosen: GraphicsDetail['shadows']): MachiDetailLevel => {
    if (chosen === 'style') return own;
    if (chosen === 'high') return 'high';
    return chosen === 'off' || own === 'off' ? 'off' : 'low';
};

const textureDensity = (own: number, chosen: GraphicsDetail['textures']): number => {
    if (chosen === 'low') return Math.min(own, 0.75);
    if (chosen === 'medium') return Math.min(own, 1.1);
    return chosen === 'high' ? Math.max(own, 2) : own;
};

const effectQuality = (own: 'full' | 'balanced' | 'low', chosen: GraphicsDetail['effectResolution']): 'full' | 'balanced' | 'low' => {
    if (chosen === 'low') return 'low';
    return chosen === 'medium' && own === 'full' ? 'balanced' : own;
};

const FOG_OCTAVES: Partial<Record<GraphicsDetail['fog'], number>> = { low: 2, medium: 4 };

const rules = {
    classic: {
        details: ['textMotion', 'glow'],
        patch: (tuning, { textMotion }) => patchOf(tuning, {
            breathingFloatMultiplier: times(tuning.breathingFloatMultiplier, amount(textMotion)),
            ...(textMotion === 'off' ? { enableWordRotation: false } : {}),
        }),
    } satisfies Rule<ClassicTuning>,
    cadenza: {
        details: ['textMotion', 'glow'],
        patch: (tuning, { textMotion, glow }) => patchOf(tuning, {
            motionAmount: times(tuning.motionAmount, amount(textMotion)),
            glowIntensity: times(tuning.glowIntensity, amount(glow)),
            beamIntensity: times(tuning.beamIntensity, amount(glow)),
        }),
    } satisfies Rule<CadenzaTuning>,
    fume: {
        details: ['glow', 'decorations'],
        patch: (tuning, { glow, decorations }) => patchOf(tuning, {
            glowIntensity: times(tuning.glowIntensity, amount(glow)),
            ...(decorations === 'off' ? { disableGeometricBackground: true, hidePrintSymbols: true } : {}),
        }),
    } satisfies Rule<FumeTuning>,
    pendolo: {
        details: ['glow', 'decorations', 'camera'],
        patch: (tuning, { glow, decorations, camera }) => patchOf(tuning, {
            ...(glow === 'off' ? { enableLineGlow: false } : {}),
            ...(decorations === 'off' ? { showGearDecor: 'none' as const } : {}),
            ...(decorations === 'low' && tuning.showGearDecor === 'full' ? { showGearDecor: 'subtle' as const } : {}),
            ...(camera === 'style' ? {} : { parallaxDepth: times(tuning.parallaxDepth ?? 1, amount(camera)) }),
        }),
    } satisfies Rule<PendoloTuning>,
    sonnet: {
        details: ['camera', 'textMotion', 'decorations', 'transitions', 'textures', 'postProcess'],
        patch: (tuning, { camera, textMotion, decorations, transitions, textures, postProcess }) => patchOf(tuning, {
            cameraIntensity: times(tuning.cameraIntensity, amount(camera)),
            typographyMotion: times(tuning.typographyMotion, amount(textMotion)),
            mgDensity: times(tuning.mgDensity, part(decorations)),
            textureResolution: textureDensity(tuning.textureResolution, textures),
            ...(decorations === 'style' ? {} : { showBackgroundDecor: false }),
            ...(decorations === 'off' ? { showBackgroundMg: false, showGiantDecorativeText: false, showFixedGeo: false } : {}),
            ...(transitions === 'off' ? { enableTransitions: false } : {}),
            ...(postProcess === 'off' ? { postProcessEnabled: false } : {}),
            ...(postProcess === 'light' ? { postProcessRgbShift: 0, postProcessHalftone: 0, postProcessLensDistortion: 0, postProcessLensDispersion: 0 } : {}),
        }),
    } satisfies Rule<SonnetTuning>,
    tempera: {
        details: ['camera', 'textMotion', 'decorations', 'depthOfField', 'transitions', 'textures', 'effectResolution', 'postProcess'],
        patch: (tuning, { camera, textMotion, decorations, depthOfField, transitions, textures, effectResolution, postProcess }) => patchOf(tuning, {
            cameraIntensity: times(tuning.cameraIntensity, amount(camera)),
            depthPan: times(tuning.depthPan, amount(camera)),
            glyphMotion: times(tuning.glyphMotion, amount(textMotion)),
            depthOfField: times(tuning.depthOfField, part(depthOfField)),
            textureResolution: textureDensity(tuning.textureResolution, textures),
            ...(decorations === 'style' ? {} : { showDecor: false }),
            ...(decorations === 'off' ? { showBlocks: false, showCornerMarks: false } : {}),
            ...(transitions === 'off' ? { enableTransitions: false } : {}),
            ...(effectResolution === 'style' ? {} : { postProcessTextureCompression: true }),
            ...(postProcess === 'off' ? { postProcessEnabled: false } : {}),
            ...(postProcess === 'light' ? { postProcessRgbShift: 0, postProcessLensDistortion: 0 } : {}),
        }),
    } satisfies Rule<TemperaTuning>,
    lumiere: {
        details: ['particles', 'glow', 'fog', 'depthOfField', 'effectResolution', 'decorations'],
        patch: (tuning, { particles, glow, fog, depthOfField, effectResolution, decorations }) => patchOf(tuning, {
            moteAmount: times(tuning.moteAmount, amount(particles)),
            bloom: times(tuning.bloom, amount(glow)),
            textBloom: times(tuning.textBloom, amount(glow)),
            fogOctaves: fog === 'high' ? 6 : Math.min(tuning.fogOctaves, FOG_OCTAVES[fog] ?? tuning.fogOctaves),
            renderQuality: effectQuality(tuning.renderQuality, effectResolution),
            echo: times(tuning.echo, part(decorations)),
            ...(depthOfField === 'off' ? { frontBokeh: false } : {}),
            ...(decorations === 'style' ? {} : { lineArt: false }),
            ...(decorations === 'off' ? { themeIcons: false, overlayFrame: false } : {}),
        }),
    } satisfies Rule<LumiereTuning>,
    diorama: {
        details: ['particles', 'glow', 'camera'],
        patch: (tuning, { particles, glow, camera }) => patchOf(tuning, {
            particleDensity: Math.round(times(tuning.particleDensity, amount(particles))),
            backgroundParticleCircumference: Math.round(times(tuning.backgroundParticleCircumference, amount(particles))),
            particleGlowIntensity: times(tuning.particleGlowIntensity, amount(glow)),
            glowIntensity: times(tuning.glowIntensity, amount(glow)),
            motionAmount: times(tuning.motionAmount, amount(camera)),
            ...(particles === 'off' ? { showParticles: false } : {}),
            ...(glow === 'off' ? { particleGlowEnabled: false, glowEnabled: false } : {}),
        }),
    } satisfies Rule<DioramaTuning>,
    hanabi: {
        details: ['particles', 'glow', 'decorations', 'camera', 'textMotion', 'effectResolution'],
        patch: (tuning, { particles, glow, decorations, camera, textMotion, effectResolution }) => patchOf(tuning, {
            sparkAmount: times(tuning.sparkAmount, amount(particles)),
            ambient: times(tuning.ambient, amount(particles)),
            glow: times(tuning.glow, amount(glow)),
            bloom: times(tuning.bloom, amount(glow)),
            chorusBloom: times(tuning.chorusBloom, amount(glow)),
            ornamentAmount: times(tuning.ornamentAmount, part(decorations)),
            collage: times(tuning.collage, part(decorations)),
            spin: times(tuning.spin, amount(camera)),
            riseSpeed: times(tuning.riseSpeed, amount(camera)),
            textMotion: times(tuning.textMotion, amount(textMotion)),
            renderQuality: effectQuality(tuning.renderQuality, effectResolution),
            ...(decorations === 'off' ? { overlayFrame: false } : {}),
        }),
    } satisfies Rule<HanabiTuning>,
    machi: {
        details: ['shadows', 'reflections', 'glow', 'depthOfField', 'camera'],
        patch: (tuning, { shadows, reflections, glow, depthOfField, camera }) => {
            const quality = patchOf(tuning.quality, {
                shadows: level(tuning.quality.shadows, shadows),
                reflections: level(tuning.quality.reflections, reflections),
                ...(glow === 'off' ? { glow: false } : {}),
            });
            return {
                ...patchOf(tuning, {
                    dof: times(tuning.dof, part(depthOfField)),
                    tiltShift: times(tuning.tiltShift, part(depthOfField)),
                    motionSpeed: times(tuning.motionSpeed, camera === 'off' ? 1 : amount(camera)),
                    ...(camera === 'off' ? { motion: false } : {}),
                }),
                ...(Object.keys(quality).length > 0 ? { quality: { ...tuning.quality, ...quality } } : {}),
            };
        },
    } satisfies Rule<MachiTuning>,
    nebbia: {
        details: ['particles', 'decorations', 'camera'],
        patch: (tuning, { particles, decorations, camera }) => patchOf(tuning, {
            rainHit: times(tuning.rainHit, amount(particles)),
            snow: times(tuning.snow, amount(particles)),
            dew: times(tuning.dew, amount(particles)),
            bubbles: times(tuning.bubbles, amount(particles)),
            jellies: particles === 'style' ? tuning.jellies : Math.round(times(tuning.jellies, amount(particles))),
            doodle: times(tuning.doodle, part(decorations)),
            bump: times(tuning.bump, amount(camera)),
        }),
    } satisfies Rule<NebbiaTuning>,
    metaphor: {
        details: ['decorations', 'postProcess', 'camera', 'transitions'],
        patch: (tuning, { decorations, postProcess, camera, transitions }) => patchOf(tuning, {
            blobs: times(tuning.blobs, part(decorations)),
            grain: times(tuning.grain, postPart(postProcess)),
            cameraMotion: times(tuning.cameraMotion, amount(camera)),
            ...(transitions === 'off' ? { transitions: false } : {}),
        }),
    } satisfies Rule<MetaphorTuning>,
};

export const GRAPHICS_RULES: Readonly<Record<string, Rule<object> | undefined>> = rules as unknown as Record<string, Rule<object>>;

/** 不经参数、直接画字光的样式（wordGlow.ts、环线的光）：辉光这一项对它们也起作用。 */
const GLOW_BY_DRAWING = ['partita', 'claddagh'];

/** 一项影响哪些歌词样式。 */
export const modesOfGraphicsDetail = (id: GraphicsDetailId): string[] => [
    ...Object.entries(rules).filter(([, rule]) => (rule.details as readonly GraphicsDetailId[]).includes(id)).map(([mode]) => mode),
    ...(id === 'glow' ? GLOW_BY_DRAWING : []),
];
