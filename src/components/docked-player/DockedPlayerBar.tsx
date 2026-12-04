import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { motion, useTransform } from 'framer-motion';
import { ChevronUp, Disc3, Heart, ListMusic, Loader2, Pause, Play, Shuffle, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from 'lucide-react';
import type FloatingPlayerControls from '../FloatingPlayerControls';
import { PlayerState } from '../../types';
import ProgressBar from '../ProgressBar';
import HifiBadge from '../hifi/HifiBadge';
import { loopModeIcon, loopModeLabelName } from '../shared/loopModeDisplay';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { getSizedCoverUrl } from '../../utils/coverUrl';
import { formatSongName } from '../../utils/songNameFormatter';
import { selectDisplayCoverUrl, selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../stores/usePlaybackStore';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import { DOCKED_PLAYER_BOTTOM, DOCKED_PLAYER_HEIGHT, DOCKED_PLAYER_HEIGHT_VAR, DOCKED_PLAYER_PHONE_HEIGHT, useDockedPlayerPhone } from './dockedPlayerLayout';

// src/components/docked-player/DockedPlayerBar.tsx
// 停靠在窗口底边的播放条：左边是歌，中间是控制和进度，右边是音量、队列、进播放页。和浮动胶囊收同一份 props
// （buildAppOverlaysModel 的 floatingControls），按钮的规则也是同一套；没有歌时不画。高度写进 CSS 变量，内容区让位。
// 手机上是一行的迷你条：封面与歌名（点开播放页，进度、循环、洗牌都在那里）、喜欢、播放、下一首、队列，顶边一道细进度。

type DockedPlayerBarProps = React.ComponentProps<typeof FloatingPlayerControls>;

const iconButton = 'grid h-9 w-9 shrink-0 place-items-center rounded-full transition enabled:hover:bg-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] disabled:cursor-not-allowed disabled:opacity-30';

const VolumeControl: React.FC = () => {
    const { t } = useTranslation();
    const { volume, isMuted, setVolume, setIsMuted } = useAudioSettingsStore(useShallow(state => ({
        volume: state.volume,
        isMuted: state.isMuted,
        setVolume: state.handleSetVolume,
        setIsMuted: state.handleSetMuted,
    })));
    const shown = isMuted ? 0 : volume;
    const Icon = shown === 0 ? VolumeX : shown < 0.5 ? Volume1 : Volume2;
    return (
        <span className="hidden items-center md:flex">
            <button
                type="button"
                className={iconButton}
                aria-label={t(isMuted ? 'libraryList.unmute' : 'libraryList.mute')}
                title={t(isMuted ? 'libraryList.unmute' : 'libraryList.mute')}
                onClick={() => setIsMuted(!isMuted)}
            >
                <Icon size={18} />
            </button>
            <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={shown}
                aria-label={t('libraryList.volume')}
                onChange={event => {
                    if (isMuted) setIsMuted(false);
                    setVolume(Number(event.target.value));
                }}
                className="h-1 w-20 cursor-pointer accent-[var(--text-primary)] lg:w-24"
            />
        </span>
    );
};

/** 迷你条顶边的细进度：跟着播放位置走，不让整条播放条每帧重渲染。 */
const PhoneProgress: React.FC<{ currentTime: DockedPlayerBarProps['currentTime']; duration: number }> = ({ currentTime, duration }) => {
    const width = useTransform(currentTime, time => `${duration > 0 ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0}%`);
    return <motion.span className="block h-full" style={{ width, backgroundColor: 'var(--text-accent)' }} />;
};

const DockedPlayerBar: React.FC<DockedPlayerBarProps> = ({
    currentTime, duration, loopMode, canTogglePlay, onSeek, onTogglePlay, onToggleLoop, onNavigateToPlayer,
    isDaylight, controlsDisabled = false, trackNavigation, slotContext,
}) => {
    const { t } = useTranslation();
    const song = usePlaybackStore(selectDisplaySong);
    const coverUrl = usePlaybackStore(selectDisplayCoverUrl);
    const playerState = usePlaybackStore(selectDisplayPlayerState);
    const isLoading = usePlaybackStore(state => state.isLoadingToPlay);
    const phone = useDockedPlayerPhone();
    const height = phone ? DOCKED_PLAYER_PHONE_HEIGHT : DOCKED_PLAYER_HEIGHT;

    useEffect(() => {
        const root = document.documentElement;
        root.style.setProperty(DOCKED_PLAYER_HEIGHT_VAR, `${height}px`);
        return () => {
            root.style.removeProperty(DOCKED_PLAYER_HEIGHT_VAR);
        };
    }, [height]);

    if (!song) return null;
    const isPlaying = playerState === PlayerState.PLAYING;
    const LoopIcon = loopModeIcon(loopMode);
    const loopLabel = t(`player.${loopModeLabelName(loopMode)}`);
    const cover = coverUrl ? getSizedCoverUrl(coverUrl, 120) : null;
    const canShuffle = slotContext.canShuffle && !controlsDisabled;
    const canOpenQueue = slotContext.canInvokeCommandById('queue');
    const toggleIcon = isLoading && !canTogglePlay
        ? <Loader2 size={18} className="animate-spin" />
        : isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="translate-x-px" />;

    if (phone) {
        return (
            <section
                aria-label={t('libraryList.expandPlayer')}
                data-docked-player
                data-docked-player-phone
                className="pointer-events-auto fixed left-0 right-0 z-[90] flex items-center gap-1 border-t border-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] pl-2 pr-1"
                style={{ height, bottom: DOCKED_PLAYER_BOTTOM, color: 'var(--text-primary)', backgroundColor: 'color-mix(in srgb, var(--text-primary) 6%, var(--bg-color))' }}
            >
                <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-[color-mix(in_srgb,var(--text-primary)_12%,transparent)]">
                    <PhoneProgress currentTime={currentTime} duration={duration} />
                </span>
                <button
                    type="button"
                    onClick={onNavigateToPlayer}
                    aria-label={t('libraryList.expandPlayer')}
                    data-docked-player-expand
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                    <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-md bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]">
                        {cover ? <img src={cover} alt="" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={20} className="opacity-40" />}
                    </span>
                    <span className="min-w-0">
                        <span className="block truncate text-[14px] font-medium">{formatSongName(song)}</span>
                        <span className="block truncate text-[12px] opacity-55">{getSongArtistLabel(song)}</span>
                    </span>
                </button>
                <button
                    type="button"
                    className={iconButton}
                    onClick={slotContext.onLike}
                    disabled={slotContext.likeDisabled}
                    aria-pressed={slotContext.isLiked}
                    aria-label={t('options.playerControlSlotAction_like')}
                >
                    <Heart size={18} fill={slotContext.isLiked ? 'currentColor' : 'none'} style={{ color: slotContext.isLiked ? 'var(--text-accent)' : undefined }} />
                </button>
                <button
                    type="button"
                    onClick={onTogglePlay}
                    disabled={!canTogglePlay || controlsDisabled}
                    aria-label={t(isPlaying ? 'ui.pause' : 'ui.play')}
                    data-docked-player-toggle
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full transition disabled:opacity-40"
                >
                    {toggleIcon}
                </button>
                <button type="button" className={iconButton} onClick={trackNavigation?.onNext} disabled={!trackNavigation?.canNext} aria-label={t('options.playerControlSlotAction_next')}>
                    <SkipForward size={19} fill="currentColor" />
                </button>
                <button type="button" className={iconButton} onClick={() => slotContext.invokeCommandById('queue')} disabled={!canOpenQueue} aria-label={t('libraryList.queue')}>
                    <ListMusic size={19} />
                </button>
            </section>
        );
    }

    return (
        <section
            aria-label={t('libraryList.expandPlayer')}
            data-docked-player
            className="pointer-events-auto fixed left-0 right-0 z-[90] grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)] items-center gap-4 border-t border-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] px-4"
            style={{ height, bottom: DOCKED_PLAYER_BOTTOM, color: 'var(--text-primary)', backgroundColor: 'color-mix(in srgb, var(--text-primary) 5%, var(--bg-color))' }}
        >
            <div className="flex min-w-0 items-center gap-3">
                <button
                    type="button"
                    onClick={onNavigateToPlayer}
                    aria-label={t('libraryList.expandPlayer')}
                    title={t('libraryList.expandPlayer')}
                    data-docked-player-cover
                    className="group relative grid h-[52px] w-[52px] shrink-0 place-items-center overflow-hidden rounded-md bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]"
                >
                    {cover ? <img src={cover} alt="" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={22} className="opacity-40" />}
                    <span className="absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"><ChevronUp size={22} /></span>
                </button>
                <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium">{formatSongName(song)}</span>
                    <span className="block truncate text-[12px] opacity-55">{getSongArtistLabel(song)}</span>
                </span>
                <button
                    type="button"
                    className={iconButton}
                    onClick={slotContext.onLike}
                    disabled={slotContext.likeDisabled}
                    aria-pressed={slotContext.isLiked}
                    aria-label={t('options.playerControlSlotAction_like')}
                    title={t('options.playerControlSlotAction_like')}
                >
                    <Heart size={17} fill={slotContext.isLiked ? 'currentColor' : 'none'} style={{ color: slotContext.isLiked ? 'var(--text-accent)' : undefined }} />
                </button>
            </div>

            <div className="flex min-w-0 flex-col items-center gap-0.5">
                <div className="flex items-center gap-1">
                    <button type="button" className={iconButton} onClick={slotContext.onShuffle} disabled={!canShuffle} aria-label={t('options.playerControlSlotAction_shuffle')} title={t('options.playerControlSlotAction_shuffle')}>
                        <Shuffle size={16} />
                    </button>
                    <button type="button" className={iconButton} onClick={trackNavigation?.onPrev} disabled={!trackNavigation?.canPrev} aria-label={t('options.playerControlSlotAction_prev')} title={trackNavigation?.prevTitle ?? t('options.playerControlSlotAction_prev')}>
                        <SkipBack size={19} fill="currentColor" />
                    </button>
                    <button
                        type="button"
                        onClick={onTogglePlay}
                        disabled={!canTogglePlay || controlsDisabled}
                        aria-label={t(isPlaying ? 'ui.pause' : 'ui.play')}
                        data-docked-player-toggle
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--text-primary)] text-[color:var(--bg-color)] transition enabled:hover:scale-105 disabled:opacity-40"
                    >
                        {toggleIcon}
                    </button>
                    <button type="button" className={iconButton} onClick={trackNavigation?.onNext} disabled={!trackNavigation?.canNext} aria-label={t('options.playerControlSlotAction_next')} title={trackNavigation?.nextTitle ?? t('options.playerControlSlotAction_next')}>
                        <SkipForward size={19} fill="currentColor" />
                    </button>
                    <button type="button" className={iconButton} onClick={onToggleLoop} disabled={controlsDisabled} aria-label={loopLabel} title={loopLabel}>
                        <LoopIcon size={16} className={loopMode === 'off' ? 'opacity-50' : ''} style={{ color: loopMode === 'off' ? undefined : 'var(--text-accent)' }} />
                    </button>
                </div>
                <div className="w-full max-w-2xl">
                    <ProgressBar
                        currentTime={currentTime}
                        duration={duration}
                        onSeek={onSeek}
                        disabled={controlsDisabled || duration <= 0}
                        primaryColor="var(--text-primary)"
                        secondaryColor="var(--text-secondary)"
                        trackColor="color-mix(in srgb, var(--text-primary) 14%, transparent)"
                    />
                </div>
            </div>

            <div className="flex min-w-0 items-center justify-end gap-1">
                <span className="@container hidden min-w-0 max-w-44 flex-1 justify-end xl:flex"><HifiBadge isDaylight={isDaylight} /></span>
                <button type="button" className={iconButton} onClick={() => slotContext.invokeCommandById('queue')} disabled={!canOpenQueue} aria-label={t('libraryList.queue')} title={t('libraryList.queue')}>
                    <ListMusic size={18} />
                </button>
                <VolumeControl />
                <button type="button" className={iconButton} onClick={onNavigateToPlayer} aria-label={t('libraryList.expandPlayer')} title={t('libraryList.expandPlayer')} data-docked-player-expand>
                    <ChevronUp size={20} />
                </button>
            </div>
        </section>
    );
};

export default DockedPlayerBar;
