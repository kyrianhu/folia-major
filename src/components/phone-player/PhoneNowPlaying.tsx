import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion, useTransform, type PanInfo } from 'framer-motion';
import {
    ChevronDown, Disc3, Heart, ListMusic, ListOrdered, Loader2, Palette, Pause, Play,
    Repeat, Repeat1, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Smartphone,
} from 'lucide-react';
import type FloatingPlayerControls from '../FloatingPlayerControls';
import { PlayerState } from '../../types';
import { useReducedMotionFor } from '../../hooks/useReducedMotionFor';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { setAndroidScreenOrientation, setAndroidSystemBarsHidden, useSafeAreaStore } from '../../services/androidSystemBars';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import { selectDisplayCoverUrl, selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../stores/usePlaybackStore';
import { setStatusMessage } from '../../stores/useStatusMessageStore';
import { getSizedCoverUrl } from '../../utils/coverUrl';
import { formatSongName } from '../../utils/songNameFormatter';
import { getContrastRatio } from '../../utils/themeColorMath';
import PhoneLyrics from './PhoneLyrics';
import PhonePlayerMoreSheet from './PhonePlayerMoreSheet';
import {
    APPLE_PLAYER_SNAP_BACK_SPRING, APPLE_SHEET_SPRING, getPhoneDrawerDragRange,
    phonePlayerCardRect, phonePlayerProgress, setPhoneDrawerReleaseVelocity, springPhonePlayerProgress,
    triggerLightHaptic, usePhonePlayerCardMotion,
} from './phonePlayerMotion';
import PhoneQueue from './PhoneQueue';
import PhoneScrubber from './PhoneScrubber';
import { usePhonePlayerStore, usePhoneScreenShape, type PhonePlayerSheet } from './phonePlayerStore';
import { canCollapsePhoneDock, PHONE_DOCK, usePhoneDockStore } from '../../stores/usePhoneDockStore';
import './phonePlayer.css';

// src/components/phone-player/PhoneNowPlaying.tsx
// 统一的移动端 Folia 视觉播放页（方案 A）：
// - 移除类 Apple Music 大封面页与模糊背景，进入播放页直接展示全屏 Folia 视觉舞台（SceneHost）；
// - 竖屏底栏：播控胶囊置于进度条上方，下方一行四颗纯图标（播放模式直切 / 歌词列表 / 播放列表 / 调校）；
// - 展开 / 收起与下拉交互采用类 iOS / Apple Music 弹簧阻尼手感，未拉到位自动弹回原界面。

type PhoneNowPlayingProps = React.ComponentProps<typeof FloatingPlayerControls>;
type DirectPlayMode = 'sequential' | 'shuffle' | 'one';

const CHROME_IDLE_MS = 4000;
const DISMISS_OFFSET = 132;
const DISMISS_VELOCITY = 660;
const FADE = { duration: 0.24, ease: [0.28, 0.84, 0.42, 1] as const };

/** 判断视觉舞台底色是否偏浅，决定 HUD 胶囊用浅色墨水还是深色墨水。 */
const isLightBackdrop = (isDaylight: boolean, bgColor?: string): boolean => {
    if (!bgColor || !bgColor.startsWith('#')) return isDaylight;
    return getContrastRatio('#101014', bgColor) > getContrastRatio('#ffffff', bgColor);
};

const HudIconButton: React.FC<{
    label: string;
    onClick: () => void;
    disabled?: boolean;
    active?: boolean;
    className?: string;
    children: React.ReactNode;
}> = ({ label, onClick, disabled, active, className = '', children }) => (
    <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={active}
        onClick={onClick}
        disabled={disabled}
        className={`pp-hud ph-press grid place-items-center rounded-full disabled:opacity-35 ${active ? 'is-active' : ''} ${className}`}
    >
        {children}
    </button>
);

const HudPillButton: React.FC<{
    icon: React.ReactNode;
    label: string;
    active?: boolean;
    compact?: boolean;
    onClick: () => void;
}> = ({ icon, label, active = false, compact = false, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-label={label}
        title={label}
        className={`pp-hud ph-press flex h-11 shrink-0 items-center justify-center gap-2 ${compact ? 'w-11' : 'px-4'} text-[13.5px] font-semibold ${active ? 'is-active' : ''}`}
    >
        {icon}
        {!compact && <span>{label}</span>}
    </button>
);

const PhoneNowPlaying: React.FC<PhoneNowPlayingProps> = ({
    currentTime, lyricCurrentTime, duration, canTogglePlay = false, controlsDisabled = false, lyrics, loopMode,
    theme, isDaylight, onSeek, onTogglePlay, onToggleLoop, onNavigateBackFromPlayer, onSeekLyricTime, onPlayQueueSong,
    trackNavigation, slotContext,
}) => {
    const { t } = useTranslation();
    const song = usePlaybackStore(selectDisplaySong);
    const coverUrl = usePlaybackStore(selectDisplayCoverUrl);
    const playerState = usePlaybackStore(selectDisplayPlayerState);
    const isLoading = usePlaybackStore(state => state.isLoadingToPlay);
    const sheet = usePhonePlayerStore(state => state.sheet);
    const setSheet = usePhonePlayerStore(state => state.setSheet);
    const closeSheet = usePhonePlayerStore(state => state.closeSheet);
    const shape = usePhoneScreenShape();
    const landscape = shape === 'landscape';
    const safe = useSafeAreaStore();
    const reduced = useReducedMotionFor('uiMicroMotion');
    const [chromeShown, setChromeShown] = useState(!landscape);
    const [scrubbing, setScrubbing] = useState(false);
    const [touchSeq, setTouchSeq] = useState(0);
    const [isShuffledMode, setIsShuffledMode] = useState(false);
    const idleTimer = useRef(0);
    const pullStateRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        startProgress: number;
        lastY: number;
        lastTime: number;
        velocityY: number;
        locked: boolean;
    } | null>(null);
    const snapBackAnimRef = useRef<{ stop: () => void } | null>(null);
    // 下拉退出只在播放页展开着（或正被拖着）时可能发生；整窗口的非 passive touchmove 只在那时挂着，
    // 收起中 / 收起后哪怕这一层还没卸载，也不会让别处的滚动都去等主线程。
    const drawerPhase = usePhonePlayerStore(state => state.drawerPhase);
    const pullEnabled = drawerPhase === 'opening' || drawerPhase === 'open' || drawerPhase === 'dragging';
    const lightHud = useMemo(() => isLightBackdrop(isDaylight, theme?.backgroundColor), [isDaylight, theme?.backgroundColor]);
    const cardMotion = usePhonePlayerCardMotion(reduced, drawerPhase === 'open');
    // 卡片上沿那一行迷你条（展开开头、收起末尾看得见）：跟着卡片的左上角走、宽度随卡片；
    // 胶囊收成一行时它只有歌名与播放键，这一行照着画。
    const miniCollapsed = usePhoneDockStore(state => state.collapsed) && canCollapsePhoneDock(window.innerWidth);
    const ghostX = useTransform(phonePlayerProgress, p => phonePlayerCardRect(p).left);
    const ghostY = useTransform(phonePlayerProgress, p => phonePlayerCardRect(p).top);
    const ghostWidth = useTransform(phonePlayerProgress, p => {
        const rect = phonePlayerCardRect(p);
        return rect.right - rect.left;
    });

    const isPlaying = playerState === PlayerState.PLAYING;
    const smallArt = coverUrl ? getSizedCoverUrl(coverUrl, 120) : null;
    const close = useCallback(() => {
        onNavigateBackFromPlayer?.();
    }, [onNavigateBackFromPlayer]);
    const touched = useCallback(() => setTouchSeq(seq => seq + 1), []);

    // 播放模式直接循环：顺序播放 → 随机播放 → 单曲循环（无二级菜单）。
    const directPlayMode: DirectPlayMode = loopMode === 'one' ? 'one' : isShuffledMode ? 'shuffle' : 'sequential';
    const cyclePlayMode = useCallback(() => {
        touched();
        triggerLightHaptic(10);
        const audioStore = useAudioSettingsStore.getState();
        if (directPlayMode === 'sequential') {
            if (audioStore.loopMode !== 'all') audioStore.handleSetLoopMode('all');
            if (slotContext.canShuffle) slotContext.onShuffle();
            setIsShuffledMode(true);
            setStatusMessage({ type: 'info', text: t('phonePlayer.modeShuffle') });
            return;
        }
        if (directPlayMode === 'shuffle') {
            setIsShuffledMode(false);
            audioStore.handleSetLoopMode('one');
            setStatusMessage({ type: 'info', text: t('phonePlayer.modeRepeatOne') });
            return;
        }
        setIsShuffledMode(false);
        audioStore.handleSetLoopMode('all');
        setStatusMessage({ type: 'info', text: t('phonePlayer.modeSequential') });
    }, [directPlayMode, slotContext, t, touched]);

    const playModeMeta = directPlayMode === 'shuffle'
        ? { icon: <Shuffle size={18} />, label: t('phonePlayer.modeShuffle') }
        : directPlayMode === 'one'
            ? { icon: <Repeat1 size={18} />, label: t('phonePlayer.modeRepeatOne') }
            : { icon: <Repeat size={18} />, label: t('phonePlayer.modeSequential') };

    const suppressClickUntilRef = useRef(0);

    // 离开播放抽屉时收起子抽屉并恢复系统栏/屏幕方向（展开与收拢由 App 统一驱动 phonePlayerProgress）。
    useEffect(() => () => {
        snapBackAnimRef.current?.stop();
        snapBackAnimRef.current = null;
        usePhonePlayerStore.getState().closeSheet();
        setAndroidSystemBarsHidden(false);
        setAndroidScreenOrientation('auto');
    }, []);

    // 横竖屏切换：横屏自动隐藏系统栏并进入纯净全屏；竖屏恢复系统栏与 HUD。
    useEffect(() => {
        setAndroidSystemBarsHidden(landscape);
        setChromeShown(!landscape);
        if (landscape) closeSheet();
    }, [landscape, closeSheet]);

    // 无操作 4 秒自动淡出 HUD；正在拖动进度条或打开底部抽屉时暂停计时。
    useEffect(() => {
        window.clearTimeout(idleTimer.current);
        if (!chromeShown || scrubbing || sheet !== 'none') return undefined;
        idleTimer.current = window.setTimeout(() => setChromeShown(false), CHROME_IDLE_MS);
        return () => window.clearTimeout(idleTimer.current);
    }, [chromeShown, scrubbing, sheet, touchSeq]);

    // 点击视觉舞台空白区切换 HUD 显隐（事件照旧传递给支持点行跳转的歌词样式）。
    useEffect(() => {
        const onClick = (event: MouseEvent) => {
            if (performance.now() < suppressClickUntilRef.current) {
                event.stopImmediatePropagation();
                event.preventDefault();
                return;
            }
            const target = event.target as Element | null;
            if (!target?.closest?.('[data-testid="player-visual-surface"]')) return;
            if (usePhonePlayerStore.getState().sheet !== 'none') {
                usePhonePlayerStore.getState().closeSheet();
                return;
            }
            setChromeShown(shown => !shown);
        };
        document.addEventListener('click', onClick, true);
        return () => document.removeEventListener('click', onClick, true);
    }, []);

    // 全屏从上往下跟手滑动退出播放页：使用原生 touch 事件（passive: false + preventDefault），
    // 防止 Android WebView 抢占手势触发 pointercancel；松手后把释放速度交给 App 的关闭弹簧无缝接力缩回底部胶囊。
    useEffect(() => {
        if (reduced || !pullEnabled) return undefined;
        const PULL_IGNORE_SELECTOR = 'input, textarea, select, [role="slider"], [data-phone-scrubber], [data-phone-no-pull]';
        const TOP_OVERLAY_SELECTOR = '[data-folia-sheet="true"], [data-folia-command-overlay="true"], [data-folia-themed-overlay="true"], [data-folia-settings-subview-open="true"], [data-phone-player-sheet]';

        const beginPull = (id: number, x: number, y: number, target: Element | null) => {
            const store = usePhonePlayerStore.getState();
            if (store.sheet !== 'none' || store.drawerPhase === 'closing' || store.drawerPhase === 'closed') return;
            if (document.querySelector(TOP_OVERLAY_SELECTOR)) return;
            if (!target) return;
            if (target.closest(PULL_IGNORE_SELECTOR)) return;
            if (!target.closest('[data-testid="player-visual-surface"], [data-phone-player]')) return;
            const now = performance.now();
            pullStateRef.current = {
                pointerId: id,
                startX: x,
                startY: y,
                startProgress: Math.max(0, Math.min(1, phonePlayerProgress.get())),
                lastY: y,
                lastTime: now,
                velocityY: 0,
                locked: false,
            };
        };

        const movePull = (id: number, x: number, y: number, preventDefault?: () => void) => {
            const pull = pullStateRef.current;
            if (!pull || pull.pointerId !== id) return;
            const dx = x - pull.startX;
            const dy = y - pull.startY;
            if (!pull.locked) {
                if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) {
                    pullStateRef.current = null;
                    return;
                }
                if (dy > 8 && dy > Math.abs(dx) * 1.1) {
                    pull.locked = true;
                    snapBackAnimRef.current?.stop();
                    snapBackAnimRef.current = null;
                    pull.startY = y;
                    pull.startProgress = Math.max(0, Math.min(1, phonePlayerProgress.get()));
                    usePhonePlayerStore.getState().setDrawerPhase('dragging');
                } else {
                    return;
                }
            }
            preventDefault?.();
            const now = performance.now();
            const dt = Math.max(1, now - pull.lastTime);
            const instantV = ((y - pull.lastY) / dt) * 1000;
            pull.velocityY = pull.velocityY * 0.35 + instantV * 0.65;
            pull.lastY = y;
            pull.lastTime = now;
            const dragRange = getPhoneDrawerDragRange();
            const lockedDy = Math.max(0, y - pull.startY);
            const nextProgress = Math.max(0, Math.min(1, pull.startProgress - lockedDy / dragRange));
            phonePlayerProgress.set(nextProgress);
        };

        const endPull = (id: number, cancelled: boolean) => {
            const pull = pullStateRef.current;
            if (!pull || pull.pointerId !== id) return;
            pullStateRef.current = null;
            if (!pull.locked) return;
            suppressClickUntilRef.current = performance.now() + 300;
            const currentProgress = phonePlayerProgress.get();
            const dragRange = getPhoneDrawerDragRange();
            const progressVelocity = -Math.min(Math.max(pull.velocityY, -2400), 2600) / dragRange;
            if (!cancelled && (currentProgress < 0.82 || (currentProgress < 0.94 && pull.velocityY > 380))) {
                triggerLightHaptic(12);
                setPhoneDrawerReleaseVelocity(Math.min(0, progressVelocity));
                usePhonePlayerStore.getState().setDrawerPhase('closing');
                close();
                return;
            }
            snapBackAnimRef.current?.stop();
            snapBackAnimRef.current = springPhonePlayerProgress(1, APPLE_PLAYER_SNAP_BACK_SPRING, {
                velocity: progressVelocity,
                onComplete: () => {
                    snapBackAnimRef.current = null;
                    if (usePhonePlayerStore.getState().drawerPhase === 'dragging') {
                        usePhonePlayerStore.getState().setDrawerPhase('open');
                    }
                },
            });
        };

        const onTouchStart = (event: TouchEvent) => {
            if (event.touches.length !== 1) return;
            const touch = event.touches[0];
            beginPull(touch.identifier, touch.clientX, touch.clientY, event.target as Element | null);
        };
        const onTouchMove = (event: TouchEvent) => {
            const pull = pullStateRef.current;
            if (!pull) return;
            for (let i = 0; i < event.touches.length; i += 1) {
                const touch = event.touches[i];
                if (touch.identifier === pull.pointerId) {
                    movePull(touch.identifier, touch.clientX, touch.clientY, () => {
                        if (event.cancelable) event.preventDefault();
                    });
                    return;
                }
            }
        };
        const onTouchEnd = (event: TouchEvent) => {
            const pull = pullStateRef.current;
            if (!pull) return;
            for (let i = 0; i < event.changedTouches.length; i += 1) {
                if (event.changedTouches[i].identifier === pull.pointerId) {
                    endPull(pull.pointerId, false);
                    return;
                }
            }
        };
        const onTouchCancel = (event: TouchEvent) => {
            const pull = pullStateRef.current;
            if (!pull) return;
            for (let i = 0; i < event.changedTouches.length; i += 1) {
                if (event.changedTouches[i].identifier === pull.pointerId) {
                    endPull(pull.pointerId, true);
                    return;
                }
            }
        };

        // 桌面预览鼠标拖拽兜底（仅 mouse，触屏完全走上方 touch 链路不冲突）。
        const onPointerDown = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse' || event.button !== 0) return;
            beginPull(event.pointerId, event.clientX, event.clientY, event.target as Element | null);
        };
        const onPointerMove = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            movePull(event.pointerId, event.clientX, event.clientY);
        };
        const onPointerUp = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            endPull(event.pointerId, false);
        };
        const onPointerCancel = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return;
            endPull(event.pointerId, true);
        };

        window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
        window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
        window.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
        window.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true });
        window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
        window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
        window.addEventListener('pointerup', onPointerUp, { capture: true, passive: true });
        window.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true });
        return () => {
            window.removeEventListener('touchstart', onTouchStart, true);
            window.removeEventListener('touchmove', onTouchMove, true);
            window.removeEventListener('touchend', onTouchEnd, true);
            window.removeEventListener('touchcancel', onTouchCancel, true);
            window.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('pointermove', onPointerMove, true);
            window.removeEventListener('pointerup', onPointerUp, true);
            window.removeEventListener('pointercancel', onPointerCancel, true);
        };
    }, [close, pullEnabled, reduced]);

    // 返回键（Escape）：先关底抽屉；没有抽屉时放行给宿主收起播放页。
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (document.querySelector('[data-folia-sheet="true"], [data-folia-command-overlay="true"], [data-folia-settings-subview-open="true"]')) return;
            if (usePhonePlayerStore.getState().sheet !== 'none') {
                event.preventDefault();
                event.stopImmediatePropagation();
                usePhonePlayerStore.getState().closeSheet();
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, []);

    const seekLine = useCallback((lyricSeconds: number) => {
        if (onSeekLyricTime) {
            onSeekLyricTime(lyricSeconds);
            return;
        }
        const offset = (lyricCurrentTime?.get() ?? currentTime.get()) - currentTime.get();
        onSeek(Math.max(0, lyricSeconds - offset));
    }, [currentTime, lyricCurrentTime, onSeek, onSeekLyricTime]);

    const toggleSheet = useCallback((target: Exclude<PhonePlayerSheet, 'none'>) => {
        touched();
        setSheet(sheet === target ? 'none' : target);
    }, [setSheet, sheet, touched]);

    const onSheetDragEnd = (_event: unknown, info: PanInfo) => {
        if (info.offset.y > DISMISS_OFFSET || info.velocity.y > DISMISS_VELOCITY) {
            closeSheet();
        }
    };

    if (!song) return null;

    const playIcon = (size: number) => (isLoading && !canTogglePlay
        ? <Loader2 size={size - 2} className="animate-spin" />
        : isPlaying
            ? <Pause size={size} fill="currentColor" strokeWidth={0} />
            : <Play size={size} fill="currentColor" strokeWidth={0} className="translate-x-0.5" />);

    // 拖动进度条时，若目标时间点已在当前音频的已缓冲区间内（本地文件 / 缓存 / 已下载的远端片段），
    // 直接实时跟手跳转；若超出已缓冲区间则仅平滑更新视觉与时间，松手后再发一次干净的 Range 请求，避免反复缓冲卡顿。
    const handleBufferedScrub = useCallback((targetSec: number) => {
        if (controlsDisabled || duration <= 0) return;
        const decks = document.querySelectorAll<HTMLAudioElement>('audio[data-playback-deck]');
        for (const deck of decks) {
            if (!deck.currentSrc || deck.readyState < 2) continue;
            const ranges = deck.buffered;
            for (let i = 0; i < ranges.length; i += 1) {
                if (targetSec >= ranges.start(i) && targetSec <= ranges.end(i)) {
                    const safeTarget = Math.min(Math.max(0, targetSec), Math.max(0, (deck.duration || duration) - 0.15));
                    deck.currentTime = safeTarget;
                    currentTime.set(safeTarget);
                    return;
                }
            }
        }
    }, [controlsDisabled, currentTime, duration]);

    const transport = (compact = false) => (
        <div className={`pp-hud flex shrink-0 items-center ${compact ? 'h-11 gap-0.5 px-1' : 'h-12 gap-1.5 px-1.5'}`}>
            <button
                type="button"
                aria-label={t('options.playerControlSlotAction_prev')}
                onClick={() => trackNavigation?.onPrev()}
                disabled={!trackNavigation?.canPrev}
                className={`ph-press grid place-items-center rounded-full disabled:opacity-30 ${compact ? 'h-9 w-9' : 'h-10 w-10'}`}
            >
                <SkipBack size={compact ? 17 : 18} fill="currentColor" strokeWidth={1.5} />
            </button>
            <button
                type="button"
                aria-label={t(isPlaying ? 'ui.pause' : 'ui.play')}
                onClick={onTogglePlay}
                disabled={!canTogglePlay || controlsDisabled}
                className={`pp-play-primary ph-press grid place-items-center rounded-full disabled:opacity-35 ${compact ? 'h-9 w-9' : 'h-10 w-10'}`}
            >
                {playIcon(compact ? 17 : 19)}
            </button>
            <button
                type="button"
                aria-label={t('options.playerControlSlotAction_next')}
                onClick={() => trackNavigation?.onNext()}
                disabled={!trackNavigation?.canNext}
                className={`ph-press grid place-items-center rounded-full disabled:opacity-30 ${compact ? 'h-9 w-9' : 'h-10 w-10'}`}
            >
                <SkipForward size={compact ? 17 : 18} fill="currentColor" strokeWidth={1.5} />
            </button>
        </div>
    );

    const scrubber = (
        <PhoneScrubber
            value={currentTime}
            max={duration}
            onCommit={onSeek}
            onScrub={handleBufferedScrub}
            disabled={controlsDisabled || duration <= 0}
            label={t('phonePlayer.progress')}
            onDragStateChange={setScrubbing}
            lightSurface={lightHud}
        />
    );

    const sheetTitle = sheet === 'lyrics'
        ? t('phonePlayer.lyricsList')
        : sheet === 'queue'
            ? t('phonePlayer.upNext')
            : t('phonePlayer.controls');

    return (
        <motion.div
            key="phone-visual-player"
            data-phone-player={landscape ? 'landscape' : 'visual'}
            data-hud-tone={lightHud ? 'light' : 'dark'}
            className={`pp-root pointer-events-none fixed inset-0 z-[95] overflow-hidden ${lightHud ? 'is-light' : ''}`}
            style={{
                // 与视觉舞台同一个卡片形状（phonePlayerMotion）；保持恒定 GPU 合成层，不在开合落定瞬间切换 willChange 避免单帧闪烁。
                clipPath: cardMotion.clipPath,
                transform: 'translateZ(0)',
                backfaceVisibility: 'hidden',
                willChange: 'transform',
                touchAction: 'none',
            }}
        >
            {!landscape && !reduced && (
                <motion.div
                    aria-hidden
                    className="pointer-events-none absolute left-0 top-0 flex items-center p-[5px]"
                    style={{ x: ghostX, y: ghostY, width: ghostWidth, height: PHONE_DOCK.miniHeight, opacity: cardMotion.ghostOpacity }}
                >
                    <span className="grid aspect-square h-full shrink-0 place-items-center overflow-hidden rounded-full bg-black/15">
                        {smallArt ? <img src={smallArt} alt="" draggable={false} decoding="async" className="h-full w-full object-cover" /> : <Disc3 size={18} className="opacity-40" />}
                    </span>
                    <span className="ml-2.5 min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold leading-[18px]">{formatSongName(song)}</span>
                        {!miniCollapsed && <span className="block truncate text-[12px] leading-4 opacity-55">{getSongArtistLabel(song)}</span>}
                    </span>
                    <span className="grid h-10 w-10 shrink-0 place-items-center">
                        {isPlaying ? <Pause size={21} fill="currentColor" strokeWidth={0} /> : <Play size={21} fill="currentColor" strokeWidth={0} className="translate-x-px" />}
                    </span>
                    {!miniCollapsed && (
                        <span className="grid h-10 w-10 shrink-0 place-items-center">
                            <SkipForward size={20} fill="currentColor" strokeWidth={2} />
                        </span>
                    )}
                </motion.div>
            )}
            <motion.div
                className="relative h-full w-full"
                style={{
                    y: cardMotion.contentY,
                    scale: cardMotion.contentScale,
                    opacity: cardMotion.hudOpacity,
                    transformOrigin: '50% 0%',
                    willChange: 'transform, opacity',
                }}
            >
            <AnimatePresence initial={false}>
                {chromeShown && (
                    <motion.div
                        key="hud"
                        className="absolute inset-0"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={FADE}
                    >
                        {/* 柔和边缘压暗 / 提亮：提升 HUD 可读性而不遮挡视觉主体 */}
                        <div className="pp-edge-top pointer-events-none absolute inset-x-0 top-0 h-32" />
                        <div className="pp-edge-bottom pointer-events-none absolute inset-x-0 bottom-0 h-60" />

                        {landscape ? (
                            <>
                                {/* 横屏顶栏：左上返回，右上退出横屏 */}
                                <div
                                    className="pointer-events-auto absolute inset-x-0 flex items-center justify-between px-5"
                                    style={{ top: Math.max(12, safe.top + 6) }}
                                    onPointerDown={touched}
                                >
                                    <HudIconButton label={t('phonePlayer.collapse')} onClick={close} className="h-11 w-11">
                                        <ChevronDown size={22} />
                                    </HudIconButton>
                                    <HudPillButton
                                        icon={<Smartphone size={17} />}
                                        label={t('phonePlayer.exitLandscape')}
                                        onClick={() => setAndroidScreenOrientation('portrait')}
                                    />
                                </div>

                                {/* 横屏底栏：紧凑播控 + 进度条 + 四颗纯图标快捷入口 */}
                                <div
                                    className="pointer-events-auto absolute left-1/2 flex w-[min(680px,90vw)] items-center gap-3"
                                    style={{ bottom: Math.max(14, safe.bottom + 10), transform: 'translateX(-50%)' }}
                                    onPointerDown={touched}
                                >
                                    {transport(true)}
                                    <div className="min-w-0 flex-1 pt-3.5">{scrubber}</div>
                                    <HudIconButton label={playModeMeta.label} onClick={cyclePlayMode} disabled={controlsDisabled} className="h-10 w-10">
                                        {playModeMeta.icon}
                                    </HudIconButton>
                                    <HudIconButton label={t('phonePlayer.lyricsList')} active={sheet === 'lyrics'} onClick={() => toggleSheet('lyrics')} className="h-10 w-10">
                                        <ListOrdered size={18} />
                                    </HudIconButton>
                                    <HudIconButton label={t('phonePlayer.upNext')} active={sheet === 'queue'} onClick={() => toggleSheet('queue')} className="h-10 w-10">
                                        <ListMusic size={18} />
                                    </HudIconButton>
                                    <HudIconButton label={t('phonePlayer.controls')} active={sheet === 'more'} onClick={() => toggleSheet('more')} className="h-10 w-10">
                                        <SlidersHorizontal size={18} />
                                    </HudIconButton>
                                </div>
                            </>
                        ) : (
                            <>
                                {/* 竖屏顶栏：返回 + 歌曲胶囊（点开调校）+ 喜欢 + 样式切换。顶栏与底栏在大屏（折叠屏内屏）上限宽 600 居中。 */}
                                <div
                                    className="pointer-events-auto absolute inset-x-0 mx-auto flex max-w-[600px] touch-none items-center gap-2 px-4 pb-4"
                                    style={{ top: safe.top + 10 }}
                                    onPointerDown={touched}
                                >
                                    <HudIconButton label={t('phonePlayer.collapse')} onClick={close} className="h-10 w-10 shrink-0">
                                        <ChevronDown size={20} />
                                    </HudIconButton>
                                    <button
                                        type="button"
                                        onClick={() => toggleSheet('more')}
                                        aria-label={song.name}
                                        className="pp-hud ph-press flex h-10 min-w-0 flex-1 items-center gap-2.5 pl-1.5 pr-3 text-left"
                                    >
                                        <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-black/15">
                                            {smallArt ? <img src={smallArt} alt="" draggable={false} decoding="async" className="h-full w-full object-cover" /> : <Disc3 size={15} />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-[13px] font-semibold leading-[16px] opacity-90">{formatSongName(song)}</span>
                                            <span className="block truncate text-[11px] leading-[14px] opacity-60">{getSongArtistLabel(song)}</span>
                                        </span>
                                    </button>
                                    <HudIconButton
                                        label={t('options.playerControlSlotAction_like')}
                                        onClick={slotContext.onLike}
                                        disabled={slotContext.likeDisabled}
                                        className="h-10 w-10 shrink-0"
                                    >
                                        <Heart size={18} fill={slotContext.isLiked ? 'currentColor' : 'none'} className={slotContext.isLiked ? 'text-[#ff375f]' : ''} />
                                    </HudIconButton>
                                    <HudIconButton
                                        label={t('options.playerControlSlotAction_lyricStyle')}
                                        onClick={() => slotContext.invokeCommandById('visualizer-picker')}
                                        className="h-10 w-10 shrink-0"
                                    >
                                        <Palette size={18} />
                                    </HudIconButton>
                                </div>

                                {/* 竖屏底栏：播控胶囊（在进度条上方） + 进度条 + 同行四颗纯图标（播放模式直切 / 歌词 / 队列 / 调校） */}
                                <div
                                    className="pointer-events-auto absolute inset-x-0 mx-auto flex max-w-[600px] flex-col items-center gap-2.5 px-5"
                                    style={{ bottom: safe.bottom + 14 }}
                                    onPointerDown={touched}
                                >
                                    {transport(false)}
                                    <div className="w-full">{scrubber}</div>
                                    <div className="flex items-center justify-center gap-3.5 pt-0.5">
                                        <HudIconButton
                                            label={playModeMeta.label}
                                            onClick={cyclePlayMode}
                                            disabled={controlsDisabled}
                                            className="h-11 w-11"
                                        >
                                            {playModeMeta.icon}
                                        </HudIconButton>
                                        <HudIconButton
                                            label={t('phonePlayer.lyricsList')}
                                            active={sheet === 'lyrics'}
                                            onClick={() => toggleSheet('lyrics')}
                                            className="h-11 w-11"
                                        >
                                            <ListOrdered size={18} />
                                        </HudIconButton>
                                        <HudIconButton
                                            label={t('phonePlayer.upNext')}
                                            active={sheet === 'queue'}
                                            onClick={() => toggleSheet('queue')}
                                            className="h-11 w-11"
                                        >
                                            <ListMusic size={18} />
                                        </HudIconButton>
                                        <HudIconButton
                                            label={t('phonePlayer.controls')}
                                            active={sheet === 'more'}
                                            onClick={() => toggleSheet('more')}
                                            className="h-11 w-11"
                                        >
                                            <SlidersHorizontal size={18} />
                                        </HudIconButton>
                                    </div>
                                </div>
                            </>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* 统一底部抽屉：Portal 到 document.body（z-[260]），彻底脱离 transform/z-index 容器裁切与遮挡 */}
            {typeof document !== 'undefined' && createPortal(
                <AnimatePresence>
                    {sheet !== 'none' && (
                        <div className="pointer-events-auto fixed inset-0 z-[260] flex items-end justify-center">
                            <motion.div
                                aria-hidden
                                className="absolute inset-0 bg-black/42"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={FADE}
                                onClick={closeSheet}
                            />
                            <motion.section
                                key={sheet}
                                role="dialog"
                                aria-label={sheetTitle}
                                data-phone-player-sheet={sheet}
                                className="pp-sheet relative z-[1] flex w-full max-w-[680px] flex-col overflow-hidden"
                                style={{
                                    height: sheet === 'more' ? 'min(72dvh, 620px)' : `calc(100dvh - ${safe.top + 84}px)`,
                                    paddingBottom: safe.bottom,
                                    backgroundColor: 'var(--ph-sheet)',
                                    color: 'var(--ph-sheet-ink)',
                                }}
                                initial={reduced ? { opacity: 0 } : { y: '100%' }}
                                animate={reduced ? { opacity: 1 } : { y: 0 }}
                                exit={reduced ? { opacity: 0 } : { y: '100%' }}
                                transition={reduced ? FADE : APPLE_SHEET_SPRING}
                                drag={reduced ? false : 'y'}
                                dragConstraints={{ top: 0, bottom: 0 }}
                                dragElastic={{ top: 0.04, bottom: 0.65 }}
                                dragMomentum={false}
                                onDragEnd={onSheetDragEnd}
                            >
                                <div className="flex shrink-0 flex-col items-center pt-2.5">
                                    <span className="ph-sheet-handle" aria-hidden />
                                    <div className="flex w-full items-center gap-2 px-5 pb-2 pt-2">
                                        <h2 className="min-w-0 flex-1 truncate text-[18px] font-bold tracking-[-0.02em]" style={{ color: 'var(--ph-sheet-ink)' }}>{sheetTitle}</h2>
                                        <button
                                            type="button"
                                            aria-label={t('ui.close')}
                                            onClick={closeSheet}
                                            className="ph-press grid h-9 w-9 shrink-0 place-items-center rounded-full"
                                            style={{ backgroundColor: 'var(--ph-surface-strong)', color: 'var(--ph-sheet-ink)' }}
                                        >
                                            <ChevronDown size={19} />
                                        </button>
                                    </div>
                                </div>
                                <div className="min-h-0 flex-1" onPointerDown={event => event.stopPropagation()}>
                                    {sheet === 'lyrics' && (
                                        <PhoneLyrics lyrics={lyrics} time={lyricCurrentTime ?? currentTime} onSeekLine={seekLine} />
                                    )}
                                    {sheet === 'queue' && (
                                        <PhoneQueue
                                            onPlaySong={onPlayQueueSong}
                                            loopMode={loopMode}
                                            onToggleLoop={onToggleLoop}
                                            onShuffle={slotContext.onShuffle}
                                            canShuffle={slotContext.canShuffle && !controlsDisabled}
                                            controlsDisabled={controlsDisabled}
                                        />
                                    )}
                                    {sheet === 'more' && (
                                        <PhonePlayerMoreSheet song={song} slotContext={slotContext} onClose={closeSheet} onCollapsePlayer={close} />
                                    )}
                                </div>
                            </motion.section>
                        </div>
                    )}
                </AnimatePresence>,
                document.body,
            )}
            </motion.div>
        </motion.div>
    );
};

export default PhoneNowPlaying;
