import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import SceneHost from '../scenes/engine/SceneHost';
import PlayerPerformance from '../visualizer/graphics/PlayerPerformance';
import { PlayerBottomBarLayoutContext } from '../floating-player/PlayerBottomBarLayoutContext';
import { useReducedMotionFor } from '../../hooks/useReducedMotionFor';
import { useAppViewStore } from '../../stores/useAppViewStore';
import type { DualTheme, Theme } from '../../types';
import {
    APPLE_PLAYER_CLOSE_SPRING, APPLE_PLAYER_OPEN_SPRING, capturePhonePlayerOrigin,
    consumePhoneDrawerReleaseVelocity, phonePlayerProgress, springPhonePlayerProgress,
    usePhonePlayerCardMotion,
} from './phonePlayerMotion';
import { usePhonePlayerStore } from './phonePlayerStore';

type ViewState = ReturnType<typeof useAppViewStore.getState>['view'];

// src/components/phone-player/PhonePlayerVisualizerDrawer.tsx
// 独立的手机全屏播放视觉抽屉宿主（z-[93] 压暗遮罩 + z-[94] 视觉舞台）：
// - 将 drawerPhase 订阅与开合弹簧生命周期从 3300 行的 App.tsx 中完全隔离出来：
//   opening / open / dragging / closing / closed 五次状态流转零触发 App 整树重渲染；
// - 保持恒定 GPU 合成层（不在 drawerPhase 切换时变动 willChange），根治 Android WebView 落定/起手单帧闪烁；
// - 收起后 WebGL 保持热常驻但置 paused 休眠（不切 staticMode 避免场景重建），翻开零编译秒出画面。

type SceneHostProps = React.ComponentProps<typeof SceneHost>;

type PhonePlayerVisualizerDrawerProps = {
    currentView: ViewState;
    shouldMountVisualizer: boolean;
    visualizerRendererModel: Omit<SceneHostProps, 'songThemePair' | 'animateStyleSwitch'>;
    songThemePair?: DualTheme;
    theme: Theme;
    shouldHidePlayerCursor: boolean;
    idleCursorHidden: boolean;
    visualizerFadesIn: boolean;
    onContainerClick: React.MouseEventHandler<HTMLDivElement>;
};

const PhonePlayerVisualizerDrawer: React.FC<PhonePlayerVisualizerDrawerProps> = React.memo(({
    currentView,
    shouldMountVisualizer,
    visualizerRendererModel,
    songThemePair,
    theme,
    shouldHidePlayerCursor,
    idleCursorHidden,
    visualizerFadesIn,
    onContainerClick,
}) => {
    const reducePlayerSlideMotion = useReducedMotionFor('uiMicroMotion');
    const drawerPhase = usePhonePlayerStore(state => state.drawerPhase);
    const prevViewRef = useRef<ViewState>(currentView);
    const drawerAnimRef = useRef<{ stop: () => void } | null>(null);

    useEffect(() => {
        const previous = prevViewRef.current;
        prevViewRef.current = currentView;
        drawerAnimRef.current?.stop();
        drawerAnimRef.current = null;

        if (currentView === 'lattice') {
            consumePhoneDrawerReleaseVelocity();
            phonePlayerProgress.set(0);
            usePhonePlayerStore.getState().setDrawerPhase('closed');
            return undefined;
        }

        if (currentView === 'player') {
            const openVelocity = consumePhoneDrawerReleaseVelocity();
            if (reducePlayerSlideMotion) {
                phonePlayerProgress.set(1);
                usePhonePlayerStore.getState().setDrawerPhase('open');
                return undefined;
            }
            if (previous !== 'player' && phonePlayerProgress.get() >= 0.995) {
                phonePlayerProgress.set(0);
            }
            if (phonePlayerProgress.get() <= 0.001) capturePhonePlayerOrigin();
            usePhonePlayerStore.getState().setDrawerPhase('opening');
            drawerAnimRef.current = springPhonePlayerProgress(1, APPLE_PLAYER_OPEN_SPRING, {
                ...(openVelocity > 0 ? { velocity: openVelocity } : null),
                onComplete: () => {
                    if (useAppViewStore.getState().view === 'player') {
                        phonePlayerProgress.set(1);
                        usePhonePlayerStore.getState().setDrawerPhase('open');
                    }
                },
            });
            return () => {
                drawerAnimRef.current?.stop();
                drawerAnimRef.current = null;
            };
        }

        const releaseVelocity = consumePhoneDrawerReleaseVelocity();
        if (previous === 'player' && !reducePlayerSlideMotion && phonePlayerProgress.get() > 0.005) {
            capturePhonePlayerOrigin();
            usePhonePlayerStore.getState().setDrawerPhase('closing');
            drawerAnimRef.current = springPhonePlayerProgress(0, APPLE_PLAYER_CLOSE_SPRING, {
                ...(releaseVelocity !== 0 ? { velocity: releaseVelocity } : null),
                onComplete: () => {
                    if (useAppViewStore.getState().view !== 'player') {
                        phonePlayerProgress.set(0);
                        usePhonePlayerStore.getState().setDrawerPhase('closed');
                    }
                },
            });
            return () => {
                drawerAnimRef.current?.stop();
                drawerAnimRef.current = null;
            };
        }

        phonePlayerProgress.set(0);
        usePhonePlayerStore.getState().setDrawerPhase('closed');
        return undefined;
    }, [currentView, reducePlayerSlideMotion]);

    // 卸载时（如窗口形态切回桌面）归位状态。
    useEffect(() => () => {
        drawerAnimRef.current?.stop();
        drawerAnimRef.current = null;
        consumePhoneDrawerReleaseVelocity();
        phonePlayerProgress.set(0);
        usePhonePlayerStore.getState().setDrawerPhase('closed');
    }, []);

    // 从后台回来后对一次账：切后台瞬间若正好在动画/手势半途，0.9 秒后强制落定到当前页面对应的那一头。
    useEffect(() => {
        let timer = 0;
        const settle = () => {
            const phase = usePhonePlayerStore.getState().drawerPhase;
            const onPlayer = useAppViewStore.getState().view === 'player';
            if (onPlayer ? phase === 'open' : phase === 'closed') return;
            drawerAnimRef.current?.stop();
            drawerAnimRef.current = null;
            consumePhoneDrawerReleaseVelocity();
            phonePlayerProgress.set(onPlayer ? 1 : 0);
            usePhonePlayerStore.getState().setDrawerPhase(onPlayer ? 'open' : 'closed');
        };
        const onVisibility = () => {
            window.clearTimeout(timer);
            if (document.visibilityState === 'visible') timer = window.setTimeout(settle, 900);
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, []);

    const isPhonePlayerShown = currentView === 'player';
    const isPhonePlayerLayerActive = isPhonePlayerShown || drawerPhase !== 'closed';
    const isPhoneVisualizerIdle = !isPhonePlayerShown && drawerPhase === 'closed';
    const isPhonePlayerAboutToOpen = isPhonePlayerShown && drawerPhase === 'closed';
    const isPhoneVisualizerPausedForMotion = drawerPhase === 'opening' || drawerPhase === 'dragging' || drawerPhase === 'closing';
    const cardMotion = usePhonePlayerCardMotion(reducePlayerSlideMotion, drawerPhase === 'open');
    const pausedForDrawer = isPhoneVisualizerIdle || isPhoneVisualizerPausedForMotion || isPhonePlayerAboutToOpen;

    return (
        <>
            {isPhonePlayerLayerActive && !reducePlayerSlideMotion && (
                <motion.div
                    aria-hidden
                    className="pointer-events-none fixed inset-0 z-[93] bg-black"
                    style={{
                        opacity: cardMotion.scrimOpacity,
                        willChange: 'opacity',
                    }}
                />
            )}
            <motion.div
                className={`absolute inset-0 z-[94] overflow-hidden${(shouldHidePlayerCursor || idleCursorHidden) ? ' cursor-auto-hidden' : ''}${visualizerFadesIn ? ' visualizer-comes-up' : ''}`}
                data-testid="player-visual-surface"
                style={{
                    // 手机播放页浮在最上层（z-[94]），绝不套用桌面布拉维墙后的 filter: blur 过渡；
                    // 保持恒定 GPU 合成层（willChange 不随 drawerPhase 切换），消除 WebView 重建 RenderPass 造成的闪烁。
                    clipPath: cardMotion.clipPath,
                    opacity: cardMotion.surfaceOpacity,
                    transform: 'translateZ(0)',
                    backfaceVisibility: 'hidden',
                    backgroundColor: theme.backgroundColor,
                    visibility: isPhonePlayerLayerActive ? 'visible' : 'hidden',
                    pointerEvents: isPhonePlayerShown ? 'auto' : 'none',
                    touchAction: isPhonePlayerShown ? 'none' : undefined,
                    contain: 'strict',
                    willChange: 'transform, opacity',
                }}
                onClick={onContainerClick}
            >
                <motion.div
                    className="relative h-full w-full"
                    style={{
                        y: cardMotion.contentY,
                        scale: cardMotion.contentScale,
                        transformOrigin: '50% 0%',
                        willChange: 'transform',
                    }}
                >
                    <PlayerBottomBarLayoutContext.Provider value={isPhonePlayerShown}>
                        {shouldMountVisualizer && (
                            <SceneHost
                                {...visualizerRendererModel}
                                paused={visualizerRendererModel.paused || pausedForDrawer}
                                staticMode={visualizerRendererModel.staticMode}
                                backgroundStaticMode={visualizerRendererModel.backgroundStaticMode || pausedForDrawer}
                                songThemePair={songThemePair}
                                animateStyleSwitch
                            />
                        )}
                    </PlayerBottomBarLayoutContext.Provider>
                    <PlayerPerformance active={shouldMountVisualizer && isPhonePlayerShown} paused={Boolean(visualizerRendererModel.paused)} />
                </motion.div>
            </motion.div>
        </>
    );
});

PhonePlayerVisualizerDrawer.displayName = 'PhonePlayerVisualizerDrawer';

export default PhonePlayerVisualizerDrawer;
