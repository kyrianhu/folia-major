import type { LyricRenderQuality, VisualizerFrameRate } from '../types';

// src/utils/graphicsQuality.ts
// 画质：像游戏那样一个总档位加一张细项表。细项只在画的时候压在各样式自己的参数上面（components/visualizer/graphics），
// 不改样式里调好的东西；全部是「跟随样式」时画面和没有这套设置时一模一样。纯数据与纯函数。

/** 几成的量：关、低、中、跟随样式、加强。 */
export const GRAPHICS_AMOUNTS = ['off', 'low', 'medium', 'style', 'high'] as const;
export type GraphicsAmount = typeof GRAPHICS_AMOUNTS[number];
export const GRAPHICS_AMOUNT_FACTORS: Record<GraphicsAmount, number> = { off: 0, low: 0.35, medium: 0.65, style: 1, high: 1.5 };

/** 每个细项的取值，从省到费排。 */
export const GRAPHICS_CHOICES = {
    particles: GRAPHICS_AMOUNTS,
    glow: GRAPHICS_AMOUNTS,
    postProcess: ['off', 'light', 'style'],
    depthOfField: ['off', 'low', 'style'],
    shadows: ['off', 'low', 'style', 'high'],
    reflections: ['off', 'low', 'style', 'high'],
    fog: ['low', 'medium', 'style', 'high'],
    effectResolution: ['low', 'medium', 'style'],
    textures: ['low', 'medium', 'style', 'high'],
    decorations: ['off', 'low', 'style'],
    background: ['off', 'still', 'style'],
    camera: GRAPHICS_AMOUNTS,
    textMotion: GRAPHICS_AMOUNTS,
    transitions: ['off', 'style'],
} as const satisfies Record<string, readonly string[]>;

export type GraphicsDetailId = keyof typeof GRAPHICS_CHOICES;
export type GraphicsDetail = { readonly [K in GraphicsDetailId]: typeof GRAPHICS_CHOICES[K][number] };

export const GRAPHICS_DETAIL_IDS = Object.keys(GRAPHICS_CHOICES) as GraphicsDetailId[];

/** 全部跟随样式：就是没有这套设置时的样子。 */
export const STYLE_GRAPHICS_DETAIL: GraphicsDetail = Object.freeze({
    particles: 'style', glow: 'style', postProcess: 'style', depthOfField: 'style', shadows: 'style', reflections: 'style',
    fog: 'style', effectResolution: 'style', textures: 'style', decorations: 'style', background: 'style',
    camera: 'style', textMotion: 'style', transitions: 'style',
});

/** 一档预设：细项，加上帧率上限和歌词画布的分辨率、抗锯齿。 */
export type GraphicsPreset = { frameRate: VisualizerFrameRate; render: LyricRenderQuality; detail: GraphicsDetail };

export const GRAPHICS_PRESET_IDS = ['saver', 'smooth', 'balanced', 'standard', 'ultra'] as const;
export type GraphicsPresetId = typeof GRAPHICS_PRESET_IDS[number];

// 纹理和分辨率是相乘的：省的档位已经降了分辨率，纹理再降字就认不清了。
export const GRAPHICS_PRESETS: Record<GraphicsPresetId, GraphicsPreset> = {
    saver: {
        frameRate: 30,
        render: { scale: 0.5, antialias: 'off' },
        detail: {
            particles: 'low', glow: 'low', postProcess: 'off', depthOfField: 'off', shadows: 'off', reflections: 'off', fog: 'low',
            effectResolution: 'low', textures: 'style', decorations: 'low', background: 'still', camera: 'medium', textMotion: 'style', transitions: 'style',
        },
    },
    smooth: {
        frameRate: 60,
        render: { scale: 0.75, antialias: 'off' },
        detail: {
            particles: 'low', glow: 'medium', postProcess: 'off', depthOfField: 'off', shadows: 'low', reflections: 'off', fog: 'low',
            effectResolution: 'low', textures: 'medium', decorations: 'low', background: 'style', camera: 'style', textMotion: 'style', transitions: 'style',
        },
    },
    balanced: {
        frameRate: 'off',
        render: { scale: 0.85, antialias: 'auto' },
        detail: {
            particles: 'medium', glow: 'style', postProcess: 'light', depthOfField: 'low', shadows: 'low', reflections: 'low', fog: 'medium',
            effectResolution: 'medium', textures: 'medium', decorations: 'style', background: 'style', camera: 'style', textMotion: 'style', transitions: 'style',
        },
    },
    standard: { frameRate: 'off', render: { scale: 1, antialias: 'auto' }, detail: STYLE_GRAPHICS_DETAIL },
    ultra: {
        frameRate: 'off',
        render: { scale: 1.5, antialias: 'on' },
        detail: { ...STYLE_GRAPHICS_DETAIL, particles: 'high', shadows: 'high', reflections: 'high', fog: 'high', textures: 'high' },
    },
};

const isChoice = (id: GraphicsDetailId, value: unknown): boolean => (GRAPHICS_CHOICES[id] as readonly unknown[]).includes(value);

/** 存着的细项读成合法值：缺的、不认识的跟随样式。 */
export const normalizeGraphicsDetail = (raw: unknown): GraphicsDetail => {
    const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    return Object.fromEntries(GRAPHICS_DETAIL_IDS.map(id => [id, isChoice(id, input[id]) ? input[id] : 'style'])) as unknown as GraphicsDetail;
};

export const isSameGraphicsDetail = (left: GraphicsDetail, right: GraphicsDetail): boolean => (
    GRAPHICS_DETAIL_IDS.every(id => left[id] === right[id])
);

export const isStyleGraphicsDetail = (detail: GraphicsDetail): boolean => isSameGraphicsDetail(detail, STYLE_GRAPHICS_DETAIL);

/** 现在这一套正好是哪一档；动过任何一项就是自定义。 */
export const matchGraphicsPreset = (current: GraphicsPreset): GraphicsPresetId | 'custom' => (
    GRAPHICS_PRESET_IDS.find(id => {
        const preset = GRAPHICS_PRESETS[id];
        return preset.frameRate === current.frameRate
            && preset.render.scale === current.render.scale
            && preset.render.antialias === current.render.antialias
            && isSameGraphicsDetail(preset.detail, current.detail);
    }) ?? 'custom'
);

/** 动态分辨率想保住的帧率：跟着帧率上限与屏幕走，或者指定一个。 */
export const ADAPTIVE_TARGETS = ['auto', 30, 60, 90, 120] as const;
export type AdaptiveTarget = typeof ADAPTIVE_TARGETS[number];

export const isAdaptiveTarget = (value: unknown): value is AdaptiveTarget => (ADAPTIVE_TARGETS as readonly unknown[]).includes(value);
