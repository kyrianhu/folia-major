import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import ConfirmDialog from '../../../shared/ConfirmDialog';
import { MOTION_SURFACE_IDS, useMotionSettingsStore, type MotionSurfaceId } from '../../../../stores/useMotionSettingsStore';
import { useDesktopSettingsStore } from '../../../../stores/useDesktopSettingsStore';
import { usePlayerChromeSettingsStore } from '../../../../stores/usePlayerChromeSettingsStore';
import { useThemeSettingsStore } from '../../../../stores/useThemeSettingsStore';
import { useVisualizerSettingsStore } from '../../../../stores/useVisualizerSettingsStore';
import type { LyricAntialias } from '../../../../types';
import { effectiveFrameIntervalMs, VISUALIZER_FRAME_RATE_OPTIONS } from '../../../../utils/frameRateLimiter';
import { ADAPTIVE_TARGETS, GRAPHICS_PRESET_IDS, type GraphicsDetailId } from '../../../../utils/graphicsQuality';
import { useGraphicsSettingsStore } from '../../../../stores/useGraphicsSettingsStore';
import { measureDisplayRefresh } from '../../../visualizer/graphics/displayRefresh';
import { LYRIC_RENDER_SCALES } from '../../../../utils/lyricRenderQuality';
import { lyricAntialiasChoices } from '../../../visualizer/renderQuality/LyricRenderQualityRows';
import { NATIVE_BLUR_SUPPORTED } from '../../../../utils/nativeBlurSupport';
import { openPerfCheck } from '../../../perfCheck/openPerfCheck';
import { IS_ANDROID_WEBVIEW } from '../../../../utils/platform';
import { Button, Group, Link, Reveal, Row, Segmented, Select, Toggle, option, useSettingsKitTheme, type SettingsGroupDef, type SettingsOptionDef } from '../kit';
import { GpuPreferenceRow } from './graphics/GpuPreferenceRow';
import GraphicsDetailRow from './graphics/GraphicsDetailRow';
import { useGraphicsPreset } from './graphics/useGraphicsPreset';
import { useSettingsPage } from './settingsPageContext';

// src/components/modal/settings/pages/GraphicsPage.tsx
// The 动画与性能 page, laid out like a game's graphics settings: one overall level (useGraphicsPreset), what the
// picture is drawn at (frame-rate cap, resolution, anti-aliasing, dynamic resolution), every effect and every kind
// of motion as a level of its own (utils/graphicsQuality.ts; "follow the style" draws what the style itself says),
// then what saves power or works around a renderer problem (the home background, native blur, background
// throttling, the Linux glow fix, the Windows render GPU), and which parts of the interface play reduced motion.
// Nothing here needs the performance check: it only measures, and can apply a suggestion.

/** Docs page behind the "Fix lyric animation freeze on Linux" switch. */
const CHROMIUM_FD_EXHAUSTION_DOCS_URL = 'https://folia-site.cielaniska.top/guide/chromium-fd-exhaustion';

/** Native blur is not offered on Linux. */
const IS_LINUX = typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('linux');

/** The render GPU choice only does something in the Windows desktop app (electron/gpuPreference.cjs). */
const IS_WINDOWS_DESKTOP = typeof window !== 'undefined' && window.electron?.platform === 'win32';

const QUALITY: SettingsGroupDef = { id: 'graphicsQuality', titleKey: 'options.graphicsQualitySection' };
const PICTURE: SettingsGroupDef = { id: 'graphicsPicture', titleKey: 'options.graphicsPictureSection' };
const EFFECTS: SettingsGroupDef = { id: 'graphicsEffects', titleKey: 'options.graphicsEffectsSection' };
const ANIMATION: SettingsGroupDef = { id: 'graphicsAnimation', titleKey: 'options.graphicsAnimationSection' };
const PERFORMANCE: SettingsGroupDef = { id: 'graphicsPerformance', titleKey: 'options.labPerformanceSection' };
const MOTION: SettingsGroupDef = { id: 'graphicsMotion', titleKey: 'options.reduceMotionSection' };

const O = {
    preset: option(QUALITY, 'graphicsPreset', 'options.graphicsPreset'),
    fpsMeter: option(QUALITY, 'graphicsFpsMeter', 'options.graphicsFpsMeter'),
    perfCheck: option(QUALITY, 'perfCheck', 'options.perfCheck'),
    frameRate: option(PICTURE, 'visualizerFrameRate', 'options.visualizerFrameRate'),
    lyricRenderScale: option(PICTURE, 'lyricRenderScale', 'options.lyricRenderScale'),
    lyricAntialias: option(PICTURE, 'lyricAntialias', 'options.lyricAntialias'),
    adaptive: option(PICTURE, 'graphicsAdaptive', 'options.graphicsAdaptive'),
    adaptiveTarget: option(PICTURE, 'graphicsAdaptiveTarget', 'options.graphicsAdaptiveTarget'),
    staticMode: option(ANIMATION, 'enableStaticMode', 'options.enableStaticMode'),
    homeBackground: option(PERFORMANCE, 'disableHomeDynamicBackground', 'options.disableHomeDynamicBackground'),
    nativeBlur: option(PERFORMANCE, 'enablePlayerPageNativeBlur', 'options.enablePlayerPageNativeBlur'),
    backgroundThrottling: option(PERFORMANCE, 'backgroundThrottling', 'options.backgroundThrottling', { electronOnly: true }),
    glowFix: option(PERFORMANCE, 'glowBlurQuantize', 'options.glowBlurQuantize'),
    gpuPreference: option(PERFORMANCE, 'gpuPreference', 'options.gpuPreference', { electronOnly: true, available: () => IS_WINDOWS_DESKTOP }),
    followSystem: option(MOTION, 'reduceMotionFollowSystem', 'options.reduceMotionFollowSystem'),
};

/** One row per part of the interface whose motion can be reduced, in the store's order. */
const SURFACE_ROWS: Record<MotionSurfaceId, { option: SettingsOptionDef; hintKey: string }> = {
    lattice: { option: option(MOTION, 'reduceMotionLattice', 'options.reduceMotionLattice'), hintKey: 'options.reduceMotionLatticeDesc' },
    transitionOverlay: { option: option(MOTION, 'reduceMotionTransitionOverlay', 'options.reduceMotionTransitionOverlay'), hintKey: 'options.reduceMotionTransitionOverlayDesc' },
    collectionMorph: { option: option(MOTION, 'reduceMotionCollectionMorph', 'options.reduceMotionCollectionMorph'), hintKey: 'options.reduceMotionCollectionMorphDesc' },
    monetBackground: { option: option(MOTION, 'reduceMotionMonetBackground', 'options.reduceMotionMonetBackground'), hintKey: 'options.reduceMotionMonetBackgroundDesc' },
    uiMicroMotion: { option: option(MOTION, 'reduceMotionUiMicroMotion', 'options.reduceMotionUiMicroMotion'), hintKey: 'options.reduceMotionUiMicroMotionDesc' },
    settingsScroll: { option: option(MOTION, 'reduceMotionSettingsScroll', 'options.reduceMotionSettingsScroll'), hintKey: 'options.reduceMotionSettingsScrollDesc' },
};

/** The effects and the kinds of motion, each with the levels utils/graphicsQuality.ts offers. */
const EFFECT_ROWS = {
    particles: option(EFFECTS, 'graphicsParticles', 'options.graphicsParticles'),
    glow: option(EFFECTS, 'graphicsGlow', 'options.graphicsGlow'),
    postProcess: option(EFFECTS, 'graphicsPostProcess', 'options.graphicsPostProcess'),
    depthOfField: option(EFFECTS, 'graphicsDepthOfField', 'options.graphicsDepthOfField'),
    shadows: option(EFFECTS, 'graphicsShadows', 'options.graphicsShadows'),
    reflections: option(EFFECTS, 'graphicsReflections', 'options.graphicsReflections'),
    fog: option(EFFECTS, 'graphicsFog', 'options.graphicsFog'),
    effectResolution: option(EFFECTS, 'graphicsEffectResolution', 'options.graphicsEffectResolution'),
    textures: option(EFFECTS, 'graphicsTextures', 'options.graphicsTextures'),
    decorations: option(EFFECTS, 'graphicsDecorations', 'options.graphicsDecorations'),
    background: option(EFFECTS, 'graphicsBackground', 'options.graphicsBackground'),
} satisfies Partial<Record<GraphicsDetailId, SettingsOptionDef>>;
const ANIMATION_ROWS = {
    camera: option(ANIMATION, 'graphicsCamera', 'options.graphicsCamera'),
    textMotion: option(ANIMATION, 'graphicsTextMotion', 'options.graphicsTextMotion'),
    transitions: option(ANIMATION, 'graphicsTransitions', 'options.graphicsTransitions'),
} satisfies Partial<Record<GraphicsDetailId, SettingsOptionDef>>;
const rowsOf = (rows: Partial<Record<GraphicsDetailId, SettingsOptionDef>>) => (
    (Object.entries(rows) as [GraphicsDetailId, SettingsOptionDef][]).map(([id, row]) => (
        <GraphicsDetailRow key={id} id={id} option={row} hintKey={`${row.labelKey}Hint`} />
    ))
);

export const OPTIONS: SettingsOptionDef[] = [
    ...Object.values(EFFECT_ROWS),
    ...Object.values(ANIMATION_ROWS),
    ...Object.values(O).filter(row => row !== O.nativeBlur || !IS_LINUX),
    ...MOTION_SURFACE_IDS.map(surface => SURFACE_ROWS[surface].option),
];

const PRESET_CHOICES = [...GRAPHICS_PRESET_IDS, 'custom'] as const;

const GraphicsPage: React.FC = () => {
    const { t } = useTranslation();
    const { isDaylight } = useSettingsKitTheme();
    const { isElectron } = useSettingsPage();
    const theme = useThemeSettingsStore(useShallow(state => ({
        staticMode: state.staticMode,
        homeBackgroundOff: state.disableHomeDynamicBackground,
        setStaticMode: state.handleToggleStaticMode,
        setHomeBackgroundOff: state.handleToggleDisableHomeDynamicBackground,
    })));
    const nativeBlur = usePlayerChromeSettingsStore(state => state.enablePlayerPageNativeBlur);
    const setNativeBlur = usePlayerChromeSettingsStore(state => state.handleTogglePlayerPageNativeBlur);
    const backgroundThrottling = useDesktopSettingsStore(state => state.backgroundThrottling);
    const setBackgroundThrottling = useDesktopSettingsStore(state => state.handleToggleBackgroundThrottling);
    const visualizer = useVisualizerSettingsStore(useShallow(state => ({
        frameRate: state.visualizerFrameRate,
        glowFix: state.glowBlurQuantize,
        setFrameRate: state.handleSetVisualizerFrameRate,
        setGlowFix: state.handleToggleGlowBlurQuantize,
        renderQuality: state.lyricRenderQuality,
        setRenderQuality: state.handleSetLyricRenderQuality,
    })));
    const motion = useMotionSettingsStore(useShallow(state => ({
        surfaces: state.reducedMotionSurfaces,
        followSystem: state.followSystemReducedMotion,
        systemPrefers: state.systemPrefersReducedMotion,
        setSurface: state.handleToggleReducedMotionSurface,
        setFollowSystem: state.handleToggleFollowSystemReducedMotion,
    })));
    // Native blur can drop frames on some GPUs, so switching it on asks first.
    const [nativeBlurAsking, setNativeBlurAsking] = useState(false);
    const { preset, choose } = useGraphicsPreset();
    const graphics = useGraphicsSettingsStore(useShallow(state => ({
        adaptive: state.adaptiveResolution,
        target: state.adaptiveTarget,
        fpsMeter: state.fpsMeter,
        setAdaptive: state.setAdaptiveResolution,
        setTarget: state.setAdaptiveTarget,
        setFpsMeter: state.setFpsMeter,
    })));
    // The cap draws at a whole number of refreshes, so what it really comes to depends on this display.
    const [refreshMs, setRefreshMs] = useState<number | null>(null);
    useEffect(() => measureDisplayRefresh(setRefreshMs), []);
    const refreshRate = refreshMs === null ? null : Math.round(1000 / refreshMs);
    const drawnRate = refreshMs === null ? null : Math.round(1000 / effectiveFrameIntervalMs(visualizer.frameRate, refreshMs));

    return (
        <>
            <Group def={QUALITY}>
                <Row
                    option={O.preset}
                    hint={t(`options.graphicsPresetHint_${preset}`)}
                    below={(
                        <Segmented<string>
                            fill
                            value={preset}
                            options={PRESET_CHOICES.map(id => ({ value: id, label: t(`options.graphicsPreset_${id}`), disabled: id === 'custom' }))}
                            onChange={id => {
                                const chosen = GRAPHICS_PRESET_IDS.find(candidate => candidate === id);
                                if (chosen) choose(chosen);
                            }}
                        />
                    )}
                />
                <Row option={O.fpsMeter} hint={t('options.graphicsFpsMeterHint')}>
                    <Toggle checked={graphics.fpsMeter} onChange={graphics.setFpsMeter} />
                </Row>
                {(isElectron || IS_ANDROID_WEBVIEW) && (
                    <Row option={O.perfCheck} hint={t('options.graphicsPerfCheckHint')}>
                        <Button onClick={() => openPerfCheck()}>{t('options.perfCheckRun')}</Button>
                    </Row>
                )}
            </Group>

            <Group def={PICTURE}>
                <Row
                    option={O.frameRate}
                    hint={drawnRate === null ? undefined : t('options.graphicsFrameRateDrawn', { refresh: refreshRate, rate: drawnRate })}
                    note={t('options.graphicsFrameRateNote')}
                >
                    <Select<string>
                        value={String(visualizer.frameRate)}
                        options={[
                            { value: 'off', label: t('options.graphicsFrameRateOff') },
                            ...VISUALIZER_FRAME_RATE_OPTIONS.map(rate => ({ value: String(rate), label: `${rate} FPS` })),
                        ]}
                        onChange={value => {
                            visualizer.setFrameRate(VISUALIZER_FRAME_RATE_OPTIONS.find(candidate => String(candidate) === value) ?? 'off');
                        }}
                    />
                </Row>
                <Row option={O.lyricRenderScale} hint={t('options.graphicsScaleHint')} note={t('options.lyricRenderScaleDesc')}>
                    <Select<string>
                        value={String(visualizer.renderQuality.scale)}
                        options={LYRIC_RENDER_SCALES.map(scale => ({ value: String(scale), label: `${Math.round(scale * 100)}%` }))}
                        onChange={(value) => {
                            const scale = LYRIC_RENDER_SCALES.find(candidate => String(candidate) === value);
                            if (scale) visualizer.setRenderQuality({ scale });
                        }}
                    />
                </Row>
                <Row option={O.lyricAntialias} note={t('options.lyricAntialiasDesc')}>
                    <Segmented<LyricAntialias>
                        value={visualizer.renderQuality.antialias}
                        options={lyricAntialiasChoices(t)}
                        onChange={antialias => visualizer.setRenderQuality({ antialias })}
                    />
                </Row>
                <Row option={O.adaptive} hint={t('options.graphicsAdaptiveHint')} note={t('options.graphicsAdaptiveNote')}>
                    <Toggle checked={graphics.adaptive} onChange={graphics.setAdaptive} />
                </Row>
                <Reveal when={graphics.adaptive}>
                    <Row sub option={O.adaptiveTarget}>
                        <Segmented<string>
                            value={String(graphics.target)}
                            options={ADAPTIVE_TARGETS.map(target => ({ value: String(target), label: target === 'auto' ? t('options.graphicsAdaptiveAuto') : `${target}` }))}
                            onChange={value => graphics.setTarget(ADAPTIVE_TARGETS.find(candidate => String(candidate) === value) ?? 'auto')}
                        />
                    </Row>
                </Reveal>
            </Group>

            <Group def={EFFECTS} foot={t('options.graphicsEffectsFoot')}>
                {rowsOf(EFFECT_ROWS)}
            </Group>

            <Group def={ANIMATION}>
                {rowsOf(ANIMATION_ROWS)}
                <Row option={O.staticMode} hint={t('options.enableStaticModeDesc')}>
                    <Toggle checked={theme.staticMode} onChange={theme.setStaticMode} />
                </Row>
            </Group>

            <Group def={PERFORMANCE}>
                <Row option={O.homeBackground} hint={t('options.disableHomeDynamicBackgroundDesc')}>
                    <Toggle checked={theme.homeBackgroundOff} onChange={theme.setHomeBackgroundOff} />
                </Row>
                {!IS_LINUX && (
                    <Row
                        option={O.nativeBlur}
                        hint={t(NATIVE_BLUR_SUPPORTED ? 'options.enablePlayerPageNativeBlurHint' : 'options.enablePlayerPageNativeBlurUnsupported')}
                        note={t('options.enablePlayerPageNativeBlurDesc')}
                        disabled={!NATIVE_BLUR_SUPPORTED}
                    >
                        <Toggle checked={nativeBlur} disabled={!NATIVE_BLUR_SUPPORTED} onChange={enabled => (enabled ? setNativeBlurAsking(true) : setNativeBlur(false))} />
                    </Row>
                )}
                {isElectron && (
                    <Row option={O.backgroundThrottling} hint={t('options.backgroundThrottlingHint')} note={t('options.backgroundThrottlingDesc')}>
                        <Toggle checked={backgroundThrottling} onChange={setBackgroundThrottling} />
                    </Row>
                )}
                <Row
                    option={O.glowFix}
                    hint={(
                        <>
                            {t('options.glowBlurQuantizeDesc')}{' '}
                            <Link href={CHROMIUM_FD_EXHAUSTION_DOCS_URL}>{t('options.glowBlurQuantizeDocs')}</Link>
                        </>
                    )}
                >
                    <Toggle checked={visualizer.glowFix} onChange={visualizer.setGlowFix} />
                </Row>
                {IS_WINDOWS_DESKTOP && <GpuPreferenceRow option={O.gpuPreference} />}
            </Group>

            <Group def={MOTION} foot={t('options.reduceMotionSectionDesc')}>
                <Row option={O.followSystem} hint={t('options.reduceMotionFollowSystemDesc')}>
                    <Toggle checked={motion.followSystem} onChange={motion.setFollowSystem} />
                </Row>
                {/* While the system asks for reduced motion and is followed, every row below is reduced whatever its switch says. */}
                <Reveal when={motion.followSystem && motion.systemPrefers}>
                    <Row sub notice={t('options.reduceMotionForcedNotice')} />
                </Reveal>
                {MOTION_SURFACE_IDS.map(surface => (
                    <Row key={surface} option={SURFACE_ROWS[surface].option} hint={t(SURFACE_ROWS[surface].hintKey)}>
                        <Toggle checked={motion.surfaces[surface]} onChange={enabled => motion.setSurface(surface, enabled)} />
                    </Row>
                ))}
            </Group>

            <ConfirmDialog
                isOpen={nativeBlurAsking}
                isDaylight={isDaylight}
                title={t('options.nativeBlurConfirmTitle')}
                description={t('options.nativeBlurConfirmDesc')}
                confirmText={t('options.nativeBlurConfirmAction')}
                onConfirm={() => {
                    setNativeBlur(true);
                    setNativeBlurAsking(false);
                }}
                onClose={() => setNativeBlurAsking(false)}
            />
        </>
    );
};

export default GraphicsPage;
