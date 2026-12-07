import React from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Disc3, Loader2, Pause, Play, SkipForward } from 'lucide-react';
import type { SongResult } from '../../types';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { useSafeAreaStore } from '../../services/androidSystemBars';
import { useViewportWidth } from '../../hooks/usePhoneViewport';
import { canCollapsePhoneDock, PHONE_DOCK, phoneDockFrame, phoneDockTransition, usePhoneDockStore } from '../../stores/usePhoneDockStore';
import { formatSongName } from '../../utils/songNameFormatter';
import type { TrackNavigation } from '../FloatingPlayerControls';
import {
    APPLE_PLAYER_CLOSE_SPRING, capturePhonePlayerOrigin, getPhoneDrawerDragRange, phonePlayerProgress, setPhoneDrawerReleaseVelocity,
    springPhonePlayerProgress, stopPhonePlayerProgressAnimation, triggerLightHaptic, usePhoneMiniPlayerOpacity,
} from '../phone-player/phonePlayerMotion';
import { usePhonePlayerStore } from '../phone-player/phonePlayerStore';
import { useReducedMotionFor } from '../../hooks/useReducedMotionFor';

// src/components/docked-player/PhoneMiniPlayer.tsx
// 手机上的迷你播放条（100% GPU 合成动画版）：
// - 外框 DOM 尺寸与定位保持恒定（零 width / height / left / bottom 布局动画），
//   收起与展开仅通过 transform: translate3d 与 clip-path: inset(...) 在合成器线程完成，
//   保证 120Hz 列表高速滚动期间零 Layout Reflow。

type PhoneMiniPlayerProps = {
    song: SongResult;
    cover: string | null;
    isPlaying: boolean;
    isLoading: boolean;
    canTogglePlay: boolean;
    controlsDisabled: boolean;
    /** 列表界面底部有导航胶囊（PhoneDock）时上移并随滚动收起；网格 / 布拉维晶格贴底居中浮起。 */
    hasTabDock?: boolean;
    trackNavigation?: TrackNavigation | null;
    onTogglePlay: () => void;
    onNavigateToPlayer: () => void;
};

/** 手指移这么多（px）、而且主要是往上，才算上划（不然是点按）。 */
const SWIPE_LOCK_PX = 8;

/**
 * 从迷你胶囊往上划打开播放页（照 iOS Apple Music）：和播放页下拉收起是同一套跟手——手指直接写 phonePlayerProgress，
 * 卡片从胶囊此刻的位置长出来、上沿 1:1 跟着手指；松手时划过两成或往上甩就打开（速度交给展开弹簧），否则缩回胶囊。
 * 拖动期间抽屉处在 dragging：播放页那两层挂上来、可视化先暂停（和下拉时一样）。
 */
const useSwipeUpToOpen = (onOpen: () => void, enabled: boolean) => {
    const dragRef = React.useRef<{ id: number; startX: number; startY: number; lastY: number; lastTime: number; velocityY: number; locked: boolean } | null>(null);
    const suppressClickUntilRef = React.useRef(0);

    const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
        if (!enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const phase = usePhonePlayerStore.getState().drawerPhase;
        if (phase !== 'closed' && phase !== 'closing') return;
        dragRef.current = {
            id: event.pointerId, startX: event.clientX, startY: event.clientY,
            lastY: event.clientY, lastTime: performance.now(), velocityY: 0, locked: false,
        };
    };

    const onPointerMove = (event: React.PointerEvent<HTMLElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.locked) {
            if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) {
                dragRef.current = null;
                return;
            }
            if (!(-dy > SWIPE_LOCK_PX && -dy > Math.abs(dx) * 1.1)) return;
            drag.locked = true;
            drag.startY = event.clientY;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            stopPhonePlayerProgressAnimation();
            // 卡片从胶囊此刻的位置长出来（胶囊可能收成了一行）；收起途中又被抓住时接着它现在的样子。
            if (phonePlayerProgress.get() <= 0.001) capturePhonePlayerOrigin();
            usePhonePlayerStore.getState().setDrawerPhase('dragging');
        }
        const now = performance.now();
        const dt = Math.max(1, now - drag.lastTime);
        drag.velocityY = drag.velocityY * 0.35 + (((event.clientY - drag.lastY) / dt) * 1000) * 0.65;
        drag.lastY = event.clientY;
        drag.lastTime = now;
        const range = getPhoneDrawerDragRange();
        phonePlayerProgress.set(Math.max(0, Math.min(1, (drag.startY - event.clientY) / range)));
    };

    const finish = (event: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
        const drag = dragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        dragRef.current = null;
        if (!drag.locked) return;
        suppressClickUntilRef.current = performance.now() + 300;
        const progress = phonePlayerProgress.get();
        const range = getPhoneDrawerDragRange();
        // 往上甩是负的 velocityY；换成进度 / 秒（正 = 打开方向）。
        const progressVelocity = -Math.min(Math.max(drag.velocityY, -2600), 2400) / range;
        if (!cancelled && (progress > 0.2 || (progress > 0.03 && drag.velocityY < -380))) {
            triggerLightHaptic(12);
            setPhoneDrawerReleaseVelocity(Math.max(0, progressVelocity));
            onOpen();
            return;
        }
        usePhonePlayerStore.getState().setDrawerPhase('closing');
        springPhonePlayerProgress(0, APPLE_PLAYER_CLOSE_SPRING, {
            velocity: Math.min(0, progressVelocity),
            onComplete: () => {
                phonePlayerProgress.set(0);
                if (usePhonePlayerStore.getState().drawerPhase === 'closing') usePhonePlayerStore.getState().setDrawerPhase('closed');
            },
        });
    };

    // 拖过之后松手不算点按（不然胶囊上的播放键、整块的「打开」会在松手时又触发一次）。
    const onClickCapture = (event: React.MouseEvent<HTMLElement>) => {
        if (performance.now() >= suppressClickUntilRef.current) return;
        event.preventDefault();
        event.stopPropagation();
    };

    return {
        onPointerDown,
        onPointerMove,
        onPointerUp: (event: React.PointerEvent<HTMLElement>) => finish(event, false),
        onPointerCancel: (event: React.PointerEvent<HTMLElement>) => finish(event, true),
        onClickCapture,
    };
};

const PhoneMiniPlayer: React.FC<PhoneMiniPlayerProps> = ({
    song, cover, isPlaying, isLoading, canTogglePlay, controlsDisabled, hasTabDock = true, trackNavigation, onTogglePlay, onNavigateToPlayer,
}) => {
    const { t } = useTranslation();
    const storeCollapsed = usePhoneDockStore(state => state.collapsed);
    const safeBottom = useSafeAreaStore(state => state.bottom);
    const viewport = useViewportWidth();
    const collapsed = hasTabDock && storeCollapsed && canCollapsePhoneDock(viewport);
    // 与页签胶囊同一栏（大屏限宽居中）。
    const frame = phoneDockFrame(viewport);
    const miniPlayerOpacity = usePhoneMiniPlayerOpacity();

    // 收成一行 / 展开回两行全走合成器（transform 与 clip-path 的 CSS 过渡，安卓 WebView 上 120Hz 跑在合成线程）：
    // 胶囊的盒子永远是展开时的大小与位置，收起时整体往下平移到页签那一行、用 clip-path 裁掉左边让给页签的那一段；
    // 里面的封面、歌名、按钮各自平移到收起后的位置。原来改 left / width / bottom / height，每帧要重排、重画毛玻璃，
    // 而且主线程在这台机器上只有 60Hz，胶囊动得明显比旁边 120Hz 滚动的列表卡。
    const width = frame.width;
    const height = PHONE_DOCK.miniHeight;
    const dockBottom = safeBottom + PHONE_DOCK.bottomGap;
    const shrink = PHONE_DOCK.collapsedTabWidth + PHONE_DOCK.gap;
    const expandedBottom = hasTabDock ? dockBottom + PHONE_DOCK.tabHeight + PHONE_DOCK.gap : dockBottom;
    // 收起后可见部分是 [dockBottom + 1, dockBottom + 51]（上下各裁 1px，与收起的页签同高）。
    const dropY = expandedBottom - dockBottom;
    const collapsedWidth = width - shrink;
    const showsTitle = !collapsed || collapsedWidth >= 146;
    const move = phoneDockTransition('translate');
    const fade = 'opacity 180ms ease';
    const titleWidth = collapsed ? collapsedWidth - 106 : width - 146;

    // 保留底层设置页（z-[85]），播放页（z-[94]/[95]）直接盖在其上，关闭播放页时原样回到设置页。
    const open = () => {
        onNavigateToPlayer();
    };
    const reduced = useReducedMotionFor('uiMicroMotion');
    const swipe = useSwipeUpToOpen(open, !reduced);

    return (
        <>
            {/* 阴影单独一层（clip-path 会把胶囊自己的投影裁掉）：跟着胶囊平移、按可见宽度缩放（阴影是虚的，缩放看不出变形）。 */}
            {/* framer-motion 把 style 里的 scale 当成它自己的变换键：淡入淡出放外层 motion，CSS 的 scale / translate 放里层普通 div。 */}
            <motion.div aria-hidden className="pointer-events-none fixed inset-0" style={{ opacity: miniPlayerOpacity, zIndex: 90 }}>
                <div
                    className="absolute"
                    style={{
                        left: frame.left,
                        width,
                        bottom: expandedBottom,
                        height,
                        borderRadius: height / 2,
                        boxShadow: 'var(--ph-chrome-shadow)',
                        transformOrigin: '100% 50%',
                        translate: collapsed ? `0 ${dropY}px` : '0 0',
                        scale: collapsed ? `${collapsedWidth / width} ${(height - 2) / height}` : '1 1',
                        transition: phoneDockTransition('translate', 'scale'),
                    }}
                />
            </motion.div>
            <motion.section
                aria-label={t('libraryList.expandPlayer')}
                data-docked-player
                data-docked-player-phone
                data-collapsed={collapsed || undefined}
                // 收起时可见部分相对盒子的裁切（播放页的卡片从可见的那一块长出来，phonePlayerMotion 读它）。
                data-clip-left={collapsed ? shrink : 0}
                data-clip-y={collapsed ? 1 : 0}
                className="phone-glass pointer-events-auto fixed"
                {...swipe}
                style={{
                    left: frame.left,
                    width,
                    bottom: expandedBottom,
                    height,
                    color: 'var(--text-primary)',
                    opacity: miniPlayerOpacity,
                    zIndex: 90,
                    // 上划由这里自己跟手（不让 WebView 当成滚动 / 下拉刷新抢走）。
                    touchAction: 'none',
                    contain: 'layout style',
                    boxShadow: 'none',
                    translate: collapsed ? `0 ${dropY}px` : '0 0',
                    clipPath: collapsed
                        ? `inset(1px 0px 1px ${shrink}px round ${(height - 2) / 2}px)`
                        : `inset(0px 0px 0px 0px round ${height / 2}px)`,
                    // 与 PhoneDock 同一条过渡（phoneDockTransition），任何一帧两者间距恒定为 8px，绝不碰撞重叠。
                    transition: phoneDockTransition('translate', 'clip-path'),
                }}
            >
                {/* 整块可点（被裁掉的部分也点不到：clip-path 同样裁掉命中区域）。 */}
                <button
                    type="button"
                    onClick={open}
                    aria-label={t('libraryList.expandPlayer')}
                    data-docked-player-expand
                    className="absolute inset-0 [-webkit-tap-highlight-color:transparent]"
                />
                <span
                    className="pointer-events-none absolute left-[5px] top-[5px] grid place-items-center overflow-hidden rounded-full bg-[var(--ph-surface-strong)]"
                    style={{ width: height - 10, height: height - 10, translate: collapsed ? `${shrink}px 0` : '0 0', transition: move }}
                >
                    {cover ? <img src={cover} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={18} className="opacity-40" />}
                </span>
                <span
                    className="pointer-events-none absolute bottom-0 top-0 flex min-w-0 flex-col justify-center text-left"
                    style={{
                        left: height + 5,
                        width: Math.max(0, titleWidth),
                        opacity: showsTitle ? 1 : 0,
                        translate: collapsed ? `${shrink}px 0` : '0 0',
                        transition: `${move}, ${fade}`,
                    }}
                >
                    {/* 收起时歌手淡出，歌名下移 8px 落到正中（都是合成器上的动画）。 */}
                    <span className="block truncate text-[14px] font-semibold leading-[18px]" style={{ translate: collapsed ? '0 8px' : '0 0', transition: move }}>
                        {formatSongName(song)}
                    </span>
                    <span className="block truncate text-[12px] leading-4" aria-hidden={collapsed || undefined} style={{ opacity: collapsed ? 0 : 0.55, transition: fade }}>
                        {getSongArtistLabel(song)}
                    </span>
                </span>
                <button
                    type="button"
                    onClick={onTogglePlay}
                    disabled={!canTogglePlay || controlsDisabled}
                    aria-label={t(isPlaying ? 'ui.pause' : 'ui.play')}
                    data-docked-player-toggle
                    className="ph-press absolute right-[45px] grid h-10 w-10 place-items-center rounded-full disabled:opacity-40"
                    style={{ top: (height - 40) / 2, translate: collapsed ? '40px 0' : '0 0', transition: `${move}, transform 160ms ease` }}
                >
                    {isLoading && !canTogglePlay
                        ? <Loader2 size={20} className="animate-spin" />
                        : isPlaying ? <Pause size={21} fill="currentColor" strokeWidth={0} /> : <Play size={21} fill="currentColor" strokeWidth={0} className="translate-x-px" />}
                </button>
                {/* 下一首：收成一行时淡出、缩小（播放键挪到它的位置）。 */}
                <button
                    type="button"
                    className="ph-press absolute right-[5px] grid h-10 w-10 place-items-center rounded-full disabled:opacity-30"
                    style={{
                        top: (height - 40) / 2,
                        opacity: collapsed ? 0 : 1,
                        scale: collapsed ? '0.6' : '1',
                        pointerEvents: collapsed ? 'none' : undefined,
                        transition: `${fade}, ${phoneDockTransition('scale')}`,
                    }}
                    onClick={trackNavigation?.onNext}
                    disabled={collapsed || !trackNavigation?.canNext}
                    tabIndex={collapsed ? -1 : undefined}
                    aria-hidden={collapsed || undefined}
                    aria-label={t('options.playerControlSlotAction_next')}
                >
                    <SkipForward size={20} fill="currentColor" strokeWidth={2} />
                </button>
            </motion.section>
        </>
    );
};

export default PhoneMiniPlayer;
