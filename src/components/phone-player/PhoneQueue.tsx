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
// 手机播放页的「接下来播放」（学 Apple Music）：顶上一行随机播放、循环两颗开关，下面是待播的歌，正在放的那首之后的排在前面，
// 点一首从它放起（App 的 playSong，带着当前队列，和 folium 的 playQueueItem 同一条路）。

type PhoneQueueProps = {
    onPlaySong?: (song: SongResult) => void;
    loopMode: 'off' | 'all' | 'one';
    onToggleLoop: () => void;
    onShuffle: () => void;
    canShuffle: boolean;
    controlsDisabled: boolean;
};

const Toggle: React.FC<{ active: boolean; label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }> = ({ active, label, disabled, onClick, children }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-pressed={active}
        aria-label={label}
        className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition active:scale-95 disabled:opacity-35 ${active ? 'bg-white text-black' : 'bg-white/15 text-white'}`}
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
            <div className="flex shrink-0 items-center gap-2 px-6 pb-2">
                <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold">{t('phonePlayer.upNext')}</h2>
            </div>
            <div className="flex shrink-0 gap-2.5 px-6 pb-3">
                <Toggle active={false} label={t('options.playerControlSlotAction_shuffle')} disabled={!canShuffle} onClick={onShuffle}>
                    <Shuffle size={16} />
                    {t('options.playerControlSlotAction_shuffle')}
                </Toggle>
                <Toggle active={loopMode !== 'off'} label={t(`player.${loopModeLabelName(loopMode)}`)} disabled={controlsDisabled} onClick={onToggleLoop}>
                    <LoopIcon size={16} />
                    {t('phonePlayer.repeat')}
                </Toggle>
            </div>
            <div ref={scrollRef} className="phone-player-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
                {upNext.length === 0 ? (
                    <p className="px-3 py-10 text-center text-[14px] opacity-55">{t('phonePlayer.queueEmpty')}</p>
                ) : upNext.slice(0, 300).map((song, index) => {
                    const cover = getSongCoverUrl(song);
                    return (
                        <button
                            key={`${getPlaybackSongKey(song)}-${index}`}
                            type="button"
                            onClick={() => onPlaySong?.(song)}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition active:bg-white/10"
                        >
                            <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-md bg-white/10">
                                {cover ? <img src={getSizedCoverUrl(cover, 100)} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={18} className="opacity-50" />}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[15px] font-medium">{formatSongName(song)}</span>
                                <span className="block truncate text-[13px] opacity-60">{getSongArtistLabel(song)}</span>
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
};

export default PhoneQueue;
