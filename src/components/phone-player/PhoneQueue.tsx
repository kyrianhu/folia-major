import React, { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Disc3, Repeat, Repeat1, Shuffle } from 'lucide-react';
import type { SongResult } from '../../types';
import { loopModeLabelName } from '../shared/loopModeDisplay';
import { getSongArtistLabel, getSongCoverUrl } from '../../services/onlineMusic/songMetadata';
import { selectDisplaySong, usePlaybackStore } from '../../stores/usePlaybackStore';
import { getPlaybackSongKey } from '../../utils/appPlaybackGuards';
import { getSizedCoverUrl } from '../../utils/coverUrl';
import { formatSongName } from '../../utils/songNameFormatter';

// src/components/phone-player/PhoneQueue.tsx
// 视觉播放页底抽屉里的「接下来播放」：采用统一移动设计语言表面与触控按钮。

type PhoneQueueProps = {
    onPlaySong?: (song: SongResult) => void;
    loopMode: 'off' | 'all' | 'one';
    onToggleLoop: () => void;
    onShuffle: () => void;
    canShuffle: boolean;
    controlsDisabled: boolean;
};

const ActionChip: React.FC<{ active: boolean; label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }> = ({
    active, label, disabled, onClick, children,
}) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-pressed={active}
        aria-label={label}
        className="ph-press flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[13.5px] font-semibold disabled:opacity-35"
        style={active
            ? { backgroundColor: 'var(--text-accent)', color: 'var(--text-on-accent, #fff)' }
            : { backgroundColor: 'var(--ph-surface-strong)', color: 'var(--ph-sheet-ink)' }}
    >
        {children}
    </button>
);

const PhoneQueue: React.FC<PhoneQueueProps> = ({ onPlaySong, loopMode, onToggleLoop, onShuffle, canShuffle, controlsDisabled }) => {
    const { t } = useTranslation();
    const queue = usePlaybackStore(state => state.playQueue);
    const current = usePlaybackStore(selectDisplaySong);
    const currentKey = current ? getPlaybackSongKey(current) : null;
    const currentIndex = useMemo(() => queue.findIndex(song => getPlaybackSongKey(song) === currentKey), [queue, currentKey]);
    const upNext = currentIndex >= 0 ? queue.slice(currentIndex + 1) : queue;
    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        scrollRef.current?.scrollTo({ top: 0 });
    }, [currentKey]);

    const LoopIcon = loopMode === 'one' ? Repeat1 : Repeat;

    return (
        <div className="flex h-full flex-col">
            <div className="flex shrink-0 gap-2.5 px-5 pb-3 pt-1">
                <ActionChip active={false} label={t('options.playerControlSlotAction_shuffle')} disabled={!canShuffle} onClick={onShuffle}>
                    <Shuffle size={16} />
                    {t('options.playerControlSlotAction_shuffle')}
                </ActionChip>
                <ActionChip active={loopMode !== 'off'} label={t(`player.${loopModeLabelName(loopMode)}`)} disabled={controlsDisabled} onClick={onToggleLoop}>
                    <LoopIcon size={16} />
                    {t(`player.${loopModeLabelName(loopMode)}`)}
                </ActionChip>
            </div>
            <div ref={scrollRef} className="phone-player-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4">
                {upNext.length === 0 ? (
                    <p className="px-4 py-12 text-center text-[14px] opacity-55">{t('phonePlayer.queueEmpty')}</p>
                ) : upNext.slice(0, 300).map((song, index) => {
                    const cover = getSongCoverUrl(song);
                    return (
                        <button
                            key={`${getPlaybackSongKey(song)}-${index}`}
                            type="button"
                            onClick={() => onPlaySong?.(song)}
                            className="ph-press flex w-full items-center gap-3 rounded-[14px] px-3 py-2 text-left active:bg-[var(--ph-surface-strong)]"
                        >
                            <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[10px] bg-[var(--ph-surface-strong)]">
                                {cover ? <img src={getSizedCoverUrl(cover, 100)} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={18} className="opacity-45" />}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[15px] font-medium leading-5" style={{ color: 'var(--ph-sheet-ink)' }}>{formatSongName(song)}</span>
                                <span className="mt-0.5 block truncate text-[12.5px] leading-4" style={{ color: 'var(--ph-sheet-muted)' }}>{getSongArtistLabel(song)}</span>
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export default PhoneQueue;
