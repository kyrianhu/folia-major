import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, LayoutGroup, motion, useDragControls, type PanInfo } from 'framer-motion';
import {
    ChevronDown, Disc3, Heart, ListMusic, ListOrdered, Loader2, MessageSquareQuote, Palette, Pause, Play,
    SkipBack, SkipForward, Smartphone,
} from 'lucide-react';
import type FloatingPlayerControls from '../FloatingPlayerControls';
import { PlayerState } from '../../types';
import { useReducedMotionFor } from '../../hooks/useReducedMotionFor';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { setAndroidScreenOrientation, setAndroidSystemBarsHidden, useSafeAreaStore } from '../../services/androidSystemBars';
import { selectDisplayCoverUrl, selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../stores/usePlaybackStore';
import { getSizedCoverUrl } from '../../utils/coverUrl';
import { formatSongName } from '../../utils/songNameFormatter';
import PhoneLyrics from './PhoneLyrics';
import PhoneQueue from './PhoneQueue';
import PhoneScrubber from './PhoneScrubber';
import { usePhonePlayerStore, usePhoneScreenShape, type PhonePlayerPane } from './phonePlayerStore';
import './phonePlayer.css';

// src/components/phone-player/PhoneNowPlaying.tsx
// 手机的播放页：Apple Music「正在播放」的样子和 Folia 的歌词动画合成一页。
// - 封面：从底下滑上来的一整页，底色是糊开的封面；大封面（暂停时缩小）、歌名歌手、喜欢；进度条；
//   上一首 / 播放 / 下一首收在一颗胶囊里；最底下两颗胶囊：歌词、接下来播放。按住顶上往下拉收回去。
// - 歌词：就是 Folia 的歌词动画（App 这时才挂 visualizer），这一页变透明，只在上下留胶囊：顶上是歌名、歌词样式、
//   「歌词列表」（Apple 那种整篇歌词，点一行跳过去，盖在动画上的一张单子），底下是进度和播放胶囊。
//   点动画任何地方收起 / 露出胶囊，不碰它几秒也自己收起。
// - 横屏：一律歌词动画全屏（系统栏也藏起来），点一下露出播放胶囊和「退出横屏」。
// 没有音量条（用手机的音量键），没有「更多」。收到的 props 和底部胶囊同一份（buildAppOverlaysModel 的 floatingControls）。
// 胶囊不用 backdrop-filter：底下的歌词动画每帧都在变，模糊要每帧重算，手机上就卡；用半透明的实色。

type PhoneNowPlayingProps = React.ComponentProps<typeof FloatingPlayerControls>;

/** 往下拉过这么多，或者甩得够快，松手就收回去。 */
const DISMISS_OFFSET = 140;
const DISMISS_VELOCITY = 700;
const SHEET_SPRING = { type: 'spring' as const, stiffness: 340, damping: 38, mass: 0.9 };
const ART_SPRING = { type: 'spring' as const, stiffness: 260, damping: 26 };
/** 歌词动画上的胶囊，不碰它这么久就收起。 */
const CHROME_IDLE_MS = 4000;
const FADE = { duration: 0.22, ease: [0.2, 0, 0, 1] as const };

/** 糊开的封面：画进一块 48px 的 canvas（canvas 自带的 filter 只算这一次），再用 CSS 放大铺满。跨域封面画进去也照样显示。 */
const BlurredCover: React.FC<{ url: string | null; drifting: boolean }> = ({ url, drifting }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [ready, setReady] = useState(false);
    useEffect(() => {
        setReady(false);
        if (!url) return undefined;
        let cancelled = false;
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => {
            const canvas = canvasRef.current;
            const context = canvas?.getContext('2d');
            if (cancelled || !canvas || !context) return;
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.filter = 'blur(5px) saturate(1.7)';
            context.drawImage(image, -6, -6, canvas.width + 12, canvas.height + 12);
            setReady(true);
        };
        image.src = url;
        return () => {
            cancelled = true;
        };
    }, [url]);
    return (
        <div aria-hidden className="absolute inset-0 overflow-hidden bg-[#1d1d20]">
            <canvas
                ref={canvasRef}
                width={48}
                height={48}
                className={`phone-player-bg ${drifting ? 'is-spinning' : ''}`}
                style={{ opacity: ready ? 1 : 0 }}
            />
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.12)_0%,rgba(0,0,0,0.28)_45%,rgba(0,0,0,0.58)_100%)]" />
        </div>
    );
};

const IconButton: React.FC<{
    label: string; onClick: () => void; disabled?: boolean; active?: boolean; className?: string; children: React.ReactNode;
}> = ({ label, onClick, disabled, active, className = '', children }) => (
    <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={active}
        onClick={onClick}
        disabled={disabled}
        className={`phone-player-press grid place-items-center rounded-full transition disabled:opacity-30 ${active ? 'bg-white/90 text-black' : ''} ${className}`}
    >
        {children}
    </button>
);

/** 一颗胶囊按钮：图标加一个字，选中时白底黑字。 */
const PillButton: React.FC<{ icon: React.ReactNode; label: string; active?: boolean; onClick: () => void; compact?: boolean }> = ({ icon, label, active = false, onClick, compact = false }) => (
    <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        aria-label={label}
        title={label}
        className={`pp-capsule phone-player-press flex h-11 shrink-0 items-center justify-center gap-2 ${compact ? 'w-11' : 'px-4'} text-[14px] font-semibold ${active ? 'is-active' : ''}`}
    >
        {icon}
        {!compact && <span>{label}</span>}
    </button>
);

const PhoneNowPlaying: React.FC<PhoneNowPlayingProps> = ({
    currentTime, lyricCurrentTime, duration, canTogglePlay = false, controlsDisabled = false, lyrics, loopMode,
    onSeek, onTogglePlay, onToggleLoop, onNavigateBackFromPlayer, onSeekLyricTime, onPlayQueueSong, trackNavigation, slotContext,
}) => {
    const { t } = useTranslation();
    const song = usePlaybackStore(selectDisplaySong);
    const coverUrl = usePlaybackStore(selectDisplayCoverUrl);
    const playerState = usePlaybackStore(selectDisplayPlayerState);
    const isLoading = usePlaybackStore(state => state.isLoadingToPlay);
    const pane = usePhonePlayerStore(state => state.pane);
    const setPane = usePhonePlayerStore(state => state.setPane);
    const shape = usePhoneScreenShape();
    const landscape = shape === 'landscape';
    const visual = landscape || pane === 'lyrics';
    const safe = useSafeAreaStore();
    const reduced = useReducedMotionFor('uiMicroMotion');
    const dragControls = useDragControls();
    const [lyricsSheet, setLyricsSheet] = useState(false);
    // 歌词动画上的胶囊露没露出来：竖屏进来时露着，横屏进来时全屏。
    const [chromeShown, setChromeShown] = useState(!landscape);
    const idleTimer = useRef(0);
    const isPlaying = playerState === PlayerState.PLAYING;
    const art = coverUrl ? getSizedCoverUrl(coverUrl, 800) : null;
    const smallArt = coverUrl ? getSizedCoverUrl(coverUrl, 120) : null;
    const close = useCallback(() => onNavigateBackFromPlayer?.(), [onNavigateBackFromPlayer]);

    // 离开播放页时回到封面、交回屏幕方向和系统栏：下次进来是正常的样子。
    useEffect(() => () => {
        usePhonePlayerStore.setState({ pane: 'artwork' });
        setAndroidSystemBarsHidden(false);
        setAndroidScreenOrientation('auto');
    }, []);

    // 横屏：系统栏藏起来、胶囊收起；转回竖屏时放回来。
    useEffect(() => {
        setAndroidSystemBarsHidden(landscape);
        setChromeShown(!landscape);
        setLyricsSheet(false);
    }, [landscape]);

    // 歌词动画上：不碰它几秒，胶囊自己收起（歌词单子开着时不收；手指碰一下胶囊重新计时）。
    const [touchSeq, setTouchSeq] = useState(0);
    const touched = () => setTouchSeq(seq => seq + 1);
    useEffect(() => {
        window.clearTimeout(idleTimer.current);
        if (!visual || lyricsSheet || !chromeShown) return undefined;
        idleTimer.current = window.setTimeout(() => setChromeShown(false), CHROME_IDLE_MS);
        return () => window.clearTimeout(idleTimer.current);
    }, [visual, lyricsSheet, chromeShown, touchSeq]);
    useEffect(() => {
        if (!visual) setChromeShown(true);
    }, [visual]);

    // 点歌词动画（不是胶囊）：收起 / 露出胶囊。点击照样传给动画（有的样式点一行能跳过去）。
    useEffect(() => {
        if (!visual) return undefined;
        const onClick = (event: MouseEvent) => {
            const target = event.target as Element | null;
            if (!target?.closest?.('[data-testid="player-visual-surface"]')) return;
            setChromeShown(shown => !shown);
        };
        document.addEventListener('click', onClick, true);
        return () => document.removeEventListener('click', onClick, true);
    }, [visual]);

    // 返回键：先收起歌词单子，再把歌词 / 清单换回封面；都没有才交给宿主（收起播放页）。
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (document.querySelector('[aria-modal="true"]')) return;
            const consume = () => {
                event.preventDefault();
                event.stopImmediatePropagation();
            };
            if (lyricsSheet) {
                consume();
                setLyricsSheet(false);
            } else if (!landscape && usePhonePlayerStore.getState().pane !== 'artwork') {
                consume();
                usePhonePlayerStore.getState().setPane('artwork');
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [lyricsSheet, landscape]);

    const startDrag = (event: React.PointerEvent) => {
        if (visual) return;
        dragControls.start(event);
    };
    const onDragEnd = (_event: unknown, info: PanInfo) => {
        if (info.offset.y > DISMISS_OFFSET || info.velocity.y > DISMISS_VELOCITY) close();
    };

    const seekLine = (lyricSeconds: number) => {
        if (onSeekLyricTime) {
            onSeekLyricTime(lyricSeconds);
            return;
        }
        const offset = (lyricCurrentTime?.get() ?? currentTime.get()) - currentTime.get();
        onSeek(Math.max(0, lyricSeconds - offset));
    };

    const togglePane = (next: PhonePlayerPane) => setPane(pane === next ? 'artwork' : next);

    if (!song) return null;

    const playIcon = (size: number) => (isLoading && !canTogglePlay
        ? <Loader2 size={size - 4} className="animate-spin" />
        : isPlaying
            ? <Pause size={size} fill="currentColor" strokeWidth={0} />
            : <Play size={size} fill="currentColor" strokeWidth={0} className="translate-x-0.5" />);

    /** 上一首 / 播放 / 下一首：一颗胶囊。 */
    const transport = (small = false) => (
        <div className={`pp-capsule flex shrink-0 items-center ${small ? 'h-14 gap-1 px-1.5' : 'h-[68px] gap-3 px-2.5'}`}>
            <IconButton label={t('options.playerControlSlotAction_prev')} onClick={() => trackNavigation?.onPrev()} disabled={!trackNavigation?.canPrev} className={small ? 'h-11 w-11' : 'h-14 w-14'}>
                <SkipBack size={small ? 21 : 25} fill="currentColor" strokeWidth={1.5} />
            </IconButton>
            <IconButton label={t(isPlaying ? 'ui.pause' : 'ui.play')} onClick={onTogglePlay} disabled={!canTogglePlay || controlsDisabled} className={`bg-white text-black ${small ? 'h-11 w-11' : 'h-14 w-14'}`}>
                {playIcon(small ? 21 : 26)}
            </IconButton>
            <IconButton label={t('options.playerControlSlotAction_next')} onClick={() => trackNavigation?.onNext()} disabled={!trackNavigation?.canNext} className={small ? 'h-11 w-11' : 'h-14 w-14'}>
                <SkipForward size={small ? 21 : 25} fill="currentColor" strokeWidth={1.5} />
            </IconButton>
        </div>
    );

    const scrubber = (
        <PhoneScrubber
            value={currentTime}
            max={duration}
            onCommit={onSeek}
            disabled={controlsDisabled || duration <= 0}
            label={t('phonePlayer.progress')}
        />
    );

    const likeButton = (size: number, className = 'h-9 w-9') => (
        <IconButton
            label={t('options.playerControlSlotAction_like')}
            onClick={slotContext.onLike}
            disabled={slotContext.likeDisabled}
            className={`pp-capsule shrink-0 ${className}`}
        >
            <Heart size={size} fill={slotContext.isLiked ? 'currentColor' : 'none'} className={slotContext.isLiked ? 'text-[#ff375f]' : ''} />
        </IconButton>
    );

    const lyricsSheetView = (
        <AnimatePresence>
            {lyricsSheet && (
                <motion.div
                    key="lyrics-sheet"
                    className="pointer-events-auto absolute inset-x-0 bottom-0 z-[3] flex flex-col rounded-t-[28px] bg-[rgba(18,18,22,0.94)] text-white shadow-[0_-18px_48px_rgba(0,0,0,0.45)]"
                    style={{ top: safe.top + 72, paddingBottom: safe.bottom }}
                    initial={reduced ? { opacity: 0 } : { y: '100%' }}
                    animate={reduced ? { opacity: 1 } : { y: 0 }}
                    exit={reduced ? { opacity: 0 } : { y: '100%' }}
                    transition={SHEET_SPRING}
                >
                    <div className="flex shrink-0 items-center gap-2 px-5 pb-1 pt-3">
                        <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold">{t('phonePlayer.lyricsList')}</h2>
                        <IconButton label={t('ui.close')} onClick={() => setLyricsSheet(false)} className="pp-capsule h-9 w-9">
                            <ChevronDown size={20} />
                        </IconButton>
                    </div>
                    <div className="min-h-0 flex-1">
                        <PhoneLyrics lyrics={lyrics} time={lyricCurrentTime ?? currentTime} onSeekLine={seekLine} />
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );

    // —— 横屏：歌词动画全屏，点一下露出播放胶囊和「退出横屏」。 ——
    if (landscape) {
        return (
            <motion.div
                key="phone-player-landscape"
                data-phone-player="landscape"
                className="pointer-events-none fixed inset-0 z-[95] text-white"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
            >
                <AnimatePresence>
                    {chromeShown && (
                        <motion.div key="chrome" className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE}>
                            <div className="absolute inset-x-0 bottom-0 h-40 bg-[linear-gradient(0deg,rgba(0,0,0,0.45),transparent)]" />
                            <div className="pointer-events-auto absolute right-6 top-4" onPointerDown={touched}>
                                <PillButton
                                    icon={<Smartphone size={18} />}
                                    label={t('phonePlayer.exitLandscape')}
                                    onClick={() => setAndroidScreenOrientation('portrait')}
                                />
                            </div>
                            <div className="pointer-events-auto absolute bottom-5 left-1/2 flex w-[min(620px,84vw)] items-center gap-4" style={{ transform: 'translateX(-50%)' }} onPointerDown={touched}>
                                {transport(true)}
                                <div className="min-w-0 flex-1 pt-4">{scrubber}</div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </motion.div>
        );
    }

    // —— 歌词（Folia 的歌词动画）：透明的一页，上下几颗胶囊。 ——
    if (visual) {
        return (
            <motion.div
                key="phone-player-visual"
                data-phone-player="visual"
                className="pointer-events-none fixed inset-0 z-[95] text-white"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={FADE}
            >
                <AnimatePresence>
                    {chromeShown && (
                        <motion.div key="chrome" className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={FADE}>
                            <div className="absolute inset-x-0 top-0 h-36 bg-[linear-gradient(180deg,rgba(0,0,0,0.42),transparent)]" />
                            <div className="absolute inset-x-0 bottom-0 h-64 bg-[linear-gradient(0deg,rgba(0,0,0,0.5),transparent)]" />
                            <div className="pointer-events-auto absolute inset-x-0 flex items-center gap-2 px-4" style={{ top: safe.top + 10 }} onPointerDown={touched}>
                                <button type="button" onClick={() => setPane('artwork')} aria-label={t('phonePlayer.showArtwork')} className="pp-capsule phone-player-press flex h-12 min-w-0 flex-1 items-center gap-2.5 pl-1.5 pr-4 text-left">
                                    <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[999px] bg-white/10">
                                        {smallArt ? <img src={smallArt} alt="" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={18} />}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[14px] font-semibold leading-[18px]">{formatSongName(song)}</span>
                                        <span className="block truncate text-[12px] leading-4 opacity-65">{getSongArtistLabel(song)}</span>
                                    </span>
                                </button>
                                {likeButton(18, 'h-11 w-11')}
                                <PillButton compact icon={<Palette size={19} />} label={t('options.playerControlSlotAction_lyricStyle')} onClick={() => slotContext.invokeCommandById('visualizer-picker')} />
                                <PillButton compact icon={<ListOrdered size={19} />} label={t('phonePlayer.lyricsList')} active={lyricsSheet} onClick={() => setLyricsSheet(open => !open)} />
                            </div>
                            <div className="pointer-events-auto absolute inset-x-0 flex flex-col items-center gap-3 px-6" style={{ bottom: safe.bottom + 14 }} onPointerDown={touched}>
                                <div className="w-full">{scrubber}</div>
                                {transport()}
                                <div className="flex gap-2.5">
                                    <PillButton icon={<MessageSquareQuote size={18} />} label={t('phonePlayer.lyrics')} active onClick={() => setPane('artwork')} />
                                    <PillButton icon={<ListMusic size={18} />} label={t('phonePlayer.upNext')} onClick={() => setPane('queue')} />
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
                {lyricsSheetView}
            </motion.div>
        );
    }

    // —— 封面和待播清单：从底下滑上来的一整页。 ——
    return (
        <motion.div
            key="phone-player"
            role="dialog"
            aria-label={t('libraryList.expandPlayer')}
            data-phone-player="artwork"
            className="fixed inset-0 z-[95] flex flex-col overflow-hidden text-white"
            initial={reduced ? { opacity: 0 } : { y: '100%' }}
            animate={reduced ? { opacity: 1 } : { y: 0 }}
            exit={reduced ? { opacity: 0 } : { y: '100%', transition: { duration: 0.3, ease: [0.3, 0, 0.8, 0.15] } }}
            transition={SHEET_SPRING}
            drag="y"
            dragListener={false}
            dragControls={dragControls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.9 }}
            dragMomentum={false}
            onDragEnd={onDragEnd}
        >
            <BlurredCover url={smallArt} drifting={isPlaying && !reduced} />

            <div className="relative z-[1] flex shrink-0 touch-none justify-center pb-2" style={{ paddingTop: safe.top + 8 }} onPointerDown={startDrag}>
                <button type="button" onClick={close} aria-label={t('phonePlayer.collapse')} className="flex h-6 w-16 items-start justify-center">
                    <span className="h-[5px] w-10 rounded-[999px] bg-white/45" />
                </button>
            </div>

            <LayoutGroup>
                <div className="relative z-[1] flex min-h-0 flex-1 flex-col">
                    {pane === 'artwork' ? (
                        <div className="flex min-h-0 flex-1 touch-none flex-col" onPointerDown={startDrag}>
                            <div className="grid min-h-0 flex-1 place-items-center px-7">
                                <motion.div
                                    layoutId="phone-player-art"
                                    className="aspect-square overflow-hidden rounded-[14px] bg-white/10 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.55)]"
                                    style={{ width: 'min(calc(100vw - 56px), 100%, 50vh)' }}
                                    animate={{ scale: isPlaying ? 1 : 0.84 }}
                                    transition={ART_SPRING}
                                >
                                    {art ? <img src={art} alt="" draggable={false} decoding="async" className="h-full w-full object-cover" /> : <span className="grid h-full w-full place-items-center"><Disc3 size={64} className="opacity-40" /></span>}
                                </motion.div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2.5 px-7 pt-4">
                                <div className="min-w-0 flex-1">
                                    <h1 className="truncate text-[21px] font-bold leading-7">{formatSongName(song)}</h1>
                                    <p className="truncate text-[17px] leading-6 opacity-65">{getSongArtistLabel(song)}</p>
                                </div>
                                {likeButton(18)}
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="flex shrink-0 touch-none items-center gap-3 px-6 pb-3" onPointerDown={startDrag}>
                                <motion.div layoutId="phone-player-art" className="h-14 w-14 shrink-0 overflow-hidden rounded-[8px] bg-white/10 shadow-[0_8px_20px_-6px_rgba(0,0,0,0.5)]" transition={ART_SPRING}>
                                    {art ? <img src={art} alt="" draggable={false} className="h-full w-full object-cover" /> : <span className="grid h-full w-full place-items-center"><Disc3 size={22} className="opacity-40" /></span>}
                                </motion.div>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-[16px] font-bold leading-6">{formatSongName(song)}</p>
                                    <p className="truncate text-[14px] leading-5 opacity-65">{getSongArtistLabel(song)}</p>
                                </div>
                                {likeButton(17)}
                            </div>
                            <motion.div
                                key="queue"
                                className="min-h-0 flex-1"
                                initial={{ opacity: 0, y: 16 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.28, ease: [0.05, 0.7, 0.1, 1] }}
                            >
                                <PhoneQueue
                                    onPlaySong={onPlayQueueSong}
                                    loopMode={loopMode}
                                    onToggleLoop={onToggleLoop}
                                    onShuffle={slotContext.onShuffle}
                                    canShuffle={slotContext.canShuffle && !controlsDisabled}
                                    controlsDisabled={controlsDisabled}
                                />
                            </motion.div>
                        </>
                    )}
                </div>
            </LayoutGroup>

            <div className="relative z-[1] flex shrink-0 flex-col items-center gap-3 px-7 pt-3" style={{ paddingBottom: safe.bottom + 14 }}>
                <div className="w-full">{scrubber}</div>
                {transport()}
                <div className="flex gap-2.5">
                    <PillButton icon={<MessageSquareQuote size={18} />} label={t('phonePlayer.lyrics')} onClick={() => togglePane('lyrics')} />
                    <PillButton icon={<ListMusic size={18} />} label={t('phonePlayer.upNext')} active={pane === 'queue'} onClick={() => togglePane('queue')} />
                </div>
            </div>
        </motion.div>
    );
};

export default PhoneNowPlaying;
