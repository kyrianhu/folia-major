import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ListPlus, Play, Shuffle } from 'lucide-react';
import type { SongResult } from '../../../../types';
import type { LibraryPlaybackPort } from '../../../core/shared/ports.contract';
import type { ListenMix } from '../../../../services/listening/recommend';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';
import { useMixText } from './PhoneForYou';
import { MixMosaic, PlayingBars, mixGradient, usePlayingState } from './PhoneParts';

// src/library/suites/list/phone/PhoneMixPage.tsx
// 点开主页上的一份推荐歌单：大封面、标题、播放全部 / 随机播放，下面一首一行。推荐歌单最多几十首，不用虚拟列表。

const MixRow: React.FC<{ song: SongResult; index: number; onPlay: () => void; onEnqueue: () => void }> = ({ song, index, onPlay, onEnqueue }) => {
    const { t } = useTranslation();
    const state = usePlayingState(song);
    return (
        <div className="flex items-center gap-3 pl-4 pr-2">
            <button type="button" onClick={onPlay} className="phone-pressable flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left" aria-label={`${t('search.playTrack')} ${song.name}`}>
                <span className="relative shrink-0">
                    <ListCover url={getSongCoverUrl(song)} size={48} className="h-12 w-12 !rounded-lg" />
                    {state && <span className="absolute inset-0 grid place-items-center rounded-lg bg-black/35 text-white"><PlayingBars paused={state === 'paused'} /></span>}
                </span>
                <span className="min-w-0 flex-1 border-b border-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] pb-2.5 pt-1">
                    <span className="block truncate text-[14.5px] font-medium" style={state ? { color: 'var(--text-accent)' } : undefined}>
                        <span className="mr-2 text-[12px] opacity-40">{index + 1}</span>{formatSongName(song)}
                    </span>
                    <span className="block truncate text-[12px] opacity-55">{getSongArtistLabel(song)}</span>
                </span>
            </button>
            <button type="button" onClick={onEnqueue} aria-label={t('libraryList.enqueue')} data-list-row-action className="phone-pressable grid h-10 w-10 shrink-0 place-items-center rounded-full opacity-55">
                <ListPlus size={19} />
            </button>
        </div>
    );
};

const PhoneMixPage: React.FC<{ mix: ListenMix<SongResult>; playback: LibraryPlaybackPort; onBack: () => void }> = ({ mix, playback, onBack }) => {
    const { t } = useTranslation();
    const { title, subtitle } = useMixText()(mix);
    const cover = 'min(62vw, 260px)';
    return (
        <div className="phone-scroll h-full overflow-y-auto" data-list-mix-page={mix.id}>
            <div className="relative pb-5 pt-2" style={{ background: `${mixGradient(mix.id)}`, color: '#fff' }}>
                <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-24" style={{ background: 'linear-gradient(transparent, var(--bg-color))' }} />
                <button type="button" onClick={onBack} aria-label={t('libraryList.phoneHome')} data-list-back className="phone-pressable relative ml-2 grid h-11 w-11 place-items-center rounded-full">
                    <ChevronLeft size={28} />
                </button>
                <div className="relative mx-auto mt-1 overflow-hidden rounded-[22px] shadow-[0_24px_50px_-18px_rgba(0,0,0,0.6)]" style={{ width: cover, height: cover }}>
                    <MixMosaic songs={mix.songs} size={260} />
                </div>
            </div>
            <div className="px-5 text-center">
                <h1 className="truncate text-[24px] font-bold leading-tight" data-list-title>{title}</h1>
                <p className="mt-1 truncate text-[13px] opacity-55">{subtitle}</p>
                <div className="mt-4 flex gap-2.5">
                    <button type="button" onClick={() => playback.playAll(mix.songs)} className="phone-pressable flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-[14.5px] font-semibold" style={{ backgroundColor: 'var(--text-accent)', color: 'var(--text-on-accent)' }}>
                        <Play size={17} fill="currentColor" />{t('libraryList.playAll')}
                    </button>
                    <button type="button" onClick={() => playback.playAll(mix.songs, { shuffle: true })} className="phone-pressable flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] text-[14.5px] font-semibold">
                        <Shuffle size={17} />{t('libraryList.shuffle')}
                    </button>
                </div>
            </div>
            <div className="mt-4">
                {mix.songs.map((song, index) => (
                    <MixRow
                        key={getPlaybackSongKey(song)}
                        song={song}
                        index={index}
                        onPlay={() => playback.playTrack(song, mix.songs)}
                        onEnqueue={() => playback.enqueueTrack(song)}
                    />
                ))}
            </div>
        </div>
    );
};

export default PhoneMixPage;
