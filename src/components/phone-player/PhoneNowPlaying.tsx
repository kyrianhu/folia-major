import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import {
    ChevronDown, Disc3, Heart, ListMusic, ListOrdered, Loader2, Palette, Pause, Play,
    SkipBack, SkipForward, SlidersHorizontal, Smartphone,
} from 'lucide-react';
import type FloatingPlayerControls from '../FloatingPlayerControls';
import { PlayerState } from '../../types';
import { useReducedMotionFor } from '../../hooks/useReducedMotionFor';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { setAndroidScreenOrientation, setAndroidSystemBarsHidden, useSafeAreaStore } from '../../services/androidSystemBars';
import { selectDisplayCoverUrl, selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../stores/usePlaybackStore';
import { getSizedCoverUrl } from '../../utils/coverUrl';
import { formatSongName } from '../../utils/songNameFormatter';
import { getContrastRatio } from '../../utils/themeColorMath';
import PhoneLyrics from './PhoneLyrics';
import PhonePlayerMoreSheet from './PhonePlayerMoreSheet';
import PhoneQueue from './PhoneQueue';
import PhoneScrubber from './PhoneScrubber';
import { usePhonePlayerStore, usePhoneScreenShape, type PhonePlayerSheet } from './phonePlayerStore';
import './phonePlayer.css';

// src/components/phone-player/PhoneNowPlaying.tsx
// 统一的移动端 Folia 视觉播放页（方案 A）：
// - 移除类 Apple Music 大封面页与模糊背景，进入播放页直接展示全屏 Folia 视觉舞台（SceneHost）；
// - 竖屏与横屏共用一套自适应明暗的极简 HUD（无 backdrop-filter，保证底层动画 120Hz 流畅）与统一底部抽屉；
// - 底部抽屉承接「歌词列表 / 待播队列 / 调校」，打开抽屉时不卸载底层 SceneHost，切换零卡顿。

type PhoneNowPlayingProps = React.ComponentProps<typeof FloatingPlayerControls>;

const CHROME_IDLE_MS = 4000;
const DISMISS_OFFSET = 96;
const DISMISS_VELOCITY = 520;
const FADE = { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const };
const SHEET_TRANSITION = { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const };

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
    const idleTimer = useRef(0);
    const topSwipeStartY = useRef<number | null>(null);
    const lightHud = useMemo(() => isLightBackdrop(isDaylight, theme?.backgroundColor), [isDaylight, theme?.backgroundColor]);

    const isPlaying = playerState === PlayerState.PLAYING;
    const smallArt = coverUrl ? getSizedCoverUrl(coverUrl, 120) : null;
    const close = useCallback(() => onNavigateBackFromPlayer?.(), [onNavigateBackFromPlayer]);
    const touched = useCallback(() => setTouchSeq(seq => seq + 1), []);

    // 离开播放页时收起抽屉、恢复系统栏与屏幕方向设定。
    useEffect(() => () => {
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

    // 返回键（Escape）：先关底抽屉；没有抽屉时放行给宿主收起播放页。
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (document.querySelector('[data-folia-sheet="true"], [data-folia-command-overlay="true"], [data-folia-settings-overlay="true"]')) return;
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

    // 顶栏向下划一段收起播放页回到首页。
    const onTopPointerDown = (event: React.PointerEvent) => {
        touched();
        topSwipeStartY.current = event.clientY;
    };
    const onTopPointerUp = (event: React.PointerEvent) => {
        if (topSwipeStartY.current !== null && event.clientY - topSwipeStartY.current > 72) {
            close();
        }
        topSwipeStartY.current = null;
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
            className={`pp-root pointer-events-none fixed inset-0 z-[95] ${lightHud ? 'is-light' : ''}`}
            initial={reduced ? { opacity: 0 } : { y: '100%' }}
            animate={reduced
                ? { opacity: 1, transition: FADE }
                : { y: '0%', transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
            exit={reduced
                ? { opacity: 0, transition: FADE }
                : { y: '100%', transition: { duration: 0.26, ease: [0.32, 0.72, 0, 1] } }}
            style={{ willChange: 'transform' }}
        >
            <AnimatePresence>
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

                                {/* 横屏底栏：紧凑播控 + 进度条 + 快捷入口 */}
                                <div
                                    className="pointer-events-auto absolute left-1/2 flex w-[min(680px,88vw)] items-center gap-3.5"
                                    style={{ bottom: Math.max(14, safe.bottom + 10), transform: 'translateX(-50%)' }}
                                    onPointerDown={touched}
                                >
                                    {transport(true)}
                                    <div className="min-w-0 flex-1 pt-3.5">{scrubber}</div>
                                    <HudIconButton label={t('options.playerControlSlotAction_lyricStyle')} onClick={() => slotContext.invokeCommandById('visualizer-picker')} className="h-11 w-11">
                                        <Palette size={18} />
                                    </HudIconButton>
                                    <HudIconButton label={t('phonePlayer.lyricsList')} active={sheet === 'lyrics'} onClick={() => toggleSheet('lyrics')} className="h-11 w-11">
                                        <ListOrdered size={18} />
                                    </HudIconButton>
                                </div>
                            </>
                        ) : (
                            <>
                                {/* 竖屏顶栏：返回 + 歌曲胶囊（点开调校）+ 喜欢 + 样式切换；支持下拉收起播放页 */}
                                <div
                                    className="pointer-events-auto absolute inset-x-0 flex items-center gap-2 px-4"
                                    style={{ top: safe.top + 10 }}
                                    onPointerDown={onTopPointerDown}
                                    onPointerUp={onTopPointerUp}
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

                                {/* 竖屏底栏：进度条 + 播控胶囊 + 三颗统一抽屉入口 */}
                                <div
                                    className="pointer-events-auto absolute inset-x-0 flex flex-col items-center gap-3 px-5"
                                    style={{ bottom: safe.bottom + 14 }}
                                    onPointerDown={touched}
                                >
                                    <div className="w-full">{scrubber}</div>
                                    {transport(false)}
                                    <div className="flex items-center justify-center gap-2">
                                        <HudPillButton
                                            icon={<ListOrdered size={17} />}
                                            label={t('phonePlayer.lyricsList')}
                                            active={sheet === 'lyrics'}
                                            onClick={() => toggleSheet('lyrics')}
                                        />
                                        <HudPillButton
                                            icon={<ListMusic size={17} />}
                                            label={t('phonePlayer.upNext')}
                                            active={sheet === 'queue'}
                                            onClick={() => toggleSheet('queue')}
                                        />
                                        <HudPillButton
                                            icon={<SlidersHorizontal size={17} />}
                                            label={t('phonePlayer.controls')}
                                            active={sheet === 'more'}
                                            onClick={() => toggleSheet('more')}
                                        />
                                    </div>
                                </div>
                            </>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* 统一底部抽屉：采用全端一致的 --ph-sheet 材质，不卸载底层视觉舞台 */}
            <AnimatePresence>
                {sheet !== 'none' && (
                    <div className="pointer-events-auto fixed inset-0 z-[3] flex items-end justify-center">
                        <motion.div
                            aria-hidden
                            className="absolute inset-0 bg-black/45"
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
                            className="pp-sheet relative z-[1] flex w-full flex-col overflow-hidden"
                            style={{
                                height: sheet === 'more' ? 'min(72dvh, 620px)' : `calc(100dvh - ${safe.top + 84}px)`,
                                paddingBottom: safe.bottom,
                            }}
                            initial={reduced ? { opacity: 0 } : { y: '100%' }}
                            animate={reduced ? { opacity: 1 } : { y: 0 }}
                            exit={reduced ? { opacity: 0 } : { y: '100%' }}
                            transition={SHEET_TRANSITION}
                            drag={reduced ? false : 'y'}
                            dragConstraints={{ top: 0, bottom: 0 }}
                            dragElastic={{ top: 0, bottom: 0.75 }}
                            dragMomentum={false}
                            onDragEnd={onSheetDragEnd}
                        >
                            <div className="flex shrink-0 flex-col items-center pt-2.5">
                                <span className="ph-sheet-handle" aria-hidden />
                                <div className="flex w-full items-center gap-2 px-5 pb-2 pt-2">
                                    <h2 className="min-w-0 flex-1 truncate text-[18px] font-bold tracking-[-0.02em]">{sheetTitle}</h2>
                                    <button
                                        type="button"
                                        aria-label={t('ui.close')}
                                        onClick={closeSheet}
                                        className="ph-press grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--ph-surface-strong)]"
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
                                    <PhonePlayerMoreSheet song={song} slotContext={slotContext} onClose={closeSheet} />
                                )}
                            </div>
                        </motion.section>
                    </div>
                )}
            </AnimatePresence>
        </motion.div>
    );
};

export default PhoneNowPlaying;
