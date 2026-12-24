import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ListPlus, Play, Shuffle } from 'lucide-react';
import type { SongResult } from '../../../../types';
import type { LibraryPlaybackPort } from '../../../core/shared/ports.contract';
import type { ListenMix } from '../../../../services/listening/recommend';
import { getSongAlbumLabel, getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { formatTime } from '../../../../utils/appPlaybackHelpers';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';
import { ListBackButton, ListButton } from '../ListPageHeader';
import { MixMosaic, PlayingBars, mixGradient, useMixText, usePlayingState } from './ForYouParts';

// src/library/suites/list/forYou/ListMixView.tsx
// 点开主页上的一份推荐歌单。最多几十首，不用虚拟列表；双击或点左边的播放键从那首放起。

const MixRow: React.FC<{ song: SongResult; index: number; onPlay: () => void; onEnqueue: () => void }> = ({ song, index, onPlay, onEnqueue }) => {
    const { t } = useTranslation();
    const state = usePlayingState(song);
    const name = formatSongName(song);
    return (
        <div
            onDoubleClick={onPlay}
            data-list-mix-row={index}
            className="group grid h-[52px] cursor-default select-none grid-cols-[40px_minmax(0,5fr)_minmax(0,3fr)_minmax(0,3fr)_56px_40px] items-center gap-x-3 rounded-lg px-2 text-[13px] hover:bg-[color-mix(in_srgb,var(--text-primary)_5%,transparent)]"
        >
            <span className="grid place-items-center">
                <span className="col-start-1 row-start-1 tabular-nums opacity-45 group-hover:invisible">
                    {state ? <PlayingBars paused={state === 'paused'} /> : index + 1}
                </span>
                <button
                    type="button"
                    onClick={onPlay}
                    onDoubleClick={event => event.stopPropagation()}
                    aria-label={`${t('search.playTrack')} ${song.name}`}
                    className="invisible col-start-1 row-start-1 grid h-8 w-8 place-items-center rounded-full group-hover:visible"
                >
                    <Play size={16} fill="currentColor" />
                </button>
            </span>
            <span className="flex min-w-0 items-center gap-3">
                <ListCover url={getSongCoverUrl(song)} size={38} className="h-[38px] w-[38px]" />
                <span className="min-w-0 truncate font-medium" style={state ? { color: 'var(--text-accent)' } : undefined}>{name}</span>
            </span>
            <span className="truncate opacity-70">{getSongArtistLabel(song)}</span>
            <span className="truncate opacity-55">{getSongAlbumLabel(song)}</span>
            <span className="text-right tabular-nums opacity-50">{song.durationMs ? formatTime(song.durationMs / 1000) : ''}</span>
            <button
                type="button"
                onClick={onEnqueue}
                onDoubleClick={event => event.stopPropagation()}
                aria-label={t('libraryTui.enqueue')}
                title={t('libraryTui.enqueue')}
                className="invisible grid h-8 w-8 place-items-center rounded-full opacity-60 hover:bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] hover:opacity-100 group-focus-within:visible group-hover:visible"
            >
                <ListPlus size={15} />
            </button>
        </div>
    );
};

const ListMixView: React.FC<{ mix: ListenMix<SongResult>; playback: LibraryPlaybackPort; isActive: boolean; onBack: () => void }> = ({ mix, playback, isActive, onBack }) => {
    const { t } = useTranslation();
    const { title, subtitle } = useMixText()(mix);
    useEffect(() => {
        if (!isActive) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            onBack();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isActive, onBack]);
    return (
        <>
            <header className="flex shrink-0 items-end gap-5 px-5 pb-5" data-list-mix-view={mix.id}>
                <span className="block shrink-0 overflow-hidden rounded-2xl p-2" style={{ width: 168, height: 168, background: mixGradient(mix.id) }}>
                    <span className="block h-full w-full overflow-hidden rounded-xl"><MixMosaic songs={mix.songs} size={152} /></span>
                </span>
                <div className="min-w-0 flex-1">
                    <ListBackButton onClick={onBack} />
                    <h1 className="mt-3 truncate text-[26px] font-bold leading-tight" data-list-title>{title}</h1>
                    <p className="mt-1 truncate text-[12.5px] opacity-55">{subtitle}</p>
                    <div className="mt-4 flex items-center gap-2">
                        <ListButton name="play" primary icon={<Play size={16} fill="currentColor" />} onClick={() => playback.playAll(mix.songs)}>{t('libraryList.playAll')}</ListButton>
                        <ListButton name="shuffle" icon={<Shuffle size={16} />} onClick={() => playback.playAll(mix.songs, { shuffle: true })}>{t('libraryList.shuffle')}</ListButton>
                        <ListButton name="enqueue" icon={<ListPlus size={17} />} title={t('libraryList.enqueueAll')} onClick={() => playback.enqueueAll(mix.songs)} />
                    </div>
                </div>
            </header>
            <div className="custom-scrollbar list-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-8">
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
        </>
    );
};

export default ListMixView;
