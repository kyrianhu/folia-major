import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { SongResult } from '../../../../types';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import type { ListenHome, ListenMix } from '../../../../services/listening/recommend';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { refreshUnifiedLibrary } from '../../../../services/unifiedLibrary/unifiedLibrary';
import { isSongHiddenOnHome, useHiddenHomeSongsStore } from '../../../../stores/useHiddenHomeSongsStore';
import { setStatusMessage } from '../../../../stores/useStatusMessageStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';
import { LIST_TITLEBAR_GUTTER, ListButton } from '../ListPageHeader';
import { LIST_CONTENT_STYLE } from '../listLayout';
import { useListShellStore } from '../listShellStore';
import ListLikedShelf from '../mine/ListLikedShelf';
import NoSongsNote from '../mine/NoSongsNote';
import { useLikedShelf, useMineEntries, useMineProgress } from '../mine/useMineData';
import { localDayKey, pickBySeed } from './dailyPick';
import { MixCard, PlayingBars, Section, ShelfRow, SongTile, usePlayingState } from './ForYouParts';
import ListMixView from './ListMixView';
import ListenSummaryPanel from './ListenSummaryPanel';
import { useListenHome } from './useListenHome';

// src/library/suites/list/forYou/ListForYou.tsx
// 侧栏的「主页」：我的喜欢（每天换一批）、为你推荐的几份歌单、最近播放、听歌总结、常听歌手、常听的歌。
// 推荐由 useListenHome 从本机的收听记录算；还没听过几首时先放「随便听听」和最近添加，再写一句会越听越准。

/** 一份推荐至少这么多首才放出来：刚用时只有一两首，几份看上去都一样。 */
const MIN_MIX_SONGS = 3;

/** 主页里能打开的几份推荐歌单，按显示的先后。 */
const listedMixes = (home: ListenHome<SongResult>): ListenMix<SongResult>[] => [
    home.daily,
    home.daily ? null : home.shuffle,
    ...home.artistMixes,
    home.rediscover,
    home.recentlyAdded,
    home.daily ? home.shuffle : null,
].filter((mix): mix is ListenMix<SongResult> => Boolean(mix && mix.songs.length >= MIN_MIX_SONGS));

/** 今天是哪天；过了零点，窗口再回到前面时换。 */
const useDayKey = (): string => {
    const [day, setDay] = useState(() => localDayKey());
    useEffect(() => {
        const read = () => setDay(localDayKey());
        window.addEventListener('focus', read);
        document.addEventListener('visibilitychange', read);
        return () => {
            window.removeEventListener('focus', read);
            document.removeEventListener('visibilitychange', read);
        };
    }, []);
    return day;
};

const TopSongRow: React.FC<{ song: SongResult; rank: number; plays: number; onPlay: () => void }> = ({ song, rank, plays, onPlay }) => {
    const { t } = useTranslation();
    const state = usePlayingState(song);
    return (
        <button
            type="button"
            onClick={onPlay}
            data-list-top-song={rank}
            className="flex min-w-0 items-center gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]"
        >
            <span className="w-5 shrink-0 text-center text-[14px] font-bold tabular-nums opacity-40">{rank}</span>
            <span className="relative shrink-0">
                <ListCover url={getSongCoverUrl(song)} size={44} className="h-11 w-11" />
                {state && <span className="absolute inset-0 grid place-items-center rounded-md bg-black/40 text-white"><PlayingBars paused={state === 'paused'} /></span>}
            </span>
            <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium" style={state ? { color: 'var(--text-accent)' } : undefined}>{formatSongName(song)}</span>
                <span className="block truncate text-[12px] opacity-55">{getSongArtistLabel(song)} · {t('libraryList.playCount', { n: plays })}</span>
            </span>
        </button>
    );
};

const ListForYou: React.FC<LibraryHomeSurfaceProps> = ({ account, playback, isInteractive }) => {
    const { t } = useTranslation();
    const entries = useMineEntries();
    const { isReading } = useMineProgress();
    const liked = useLikedShelf(account, entries, playback);
    const home = useListenHome(entries);
    const hidden = useHiddenHomeSongsStore(state => state.hidden);
    const openMixId = useListShellStore(state => state.openMix);
    const setOpenMix = useListShellStore(state => state.setOpenMix);
    const day = useDayKey();
    const [batch, setBatch] = useState(0);
    const seed = `${day}:${batch}`;

    const likedToday = useMemo(
        () => pickBySeed(liked.items.filter(item => !isSongHiddenOnHome(hidden, item.song)), seed),
        [hidden, liked.items, seed],
    );
    const mixes = useMemo(() => (home ? listedMixes(home) : []), [home]);
    const openMix = mixes.find(mix => mix.id === openMixId);
    const recent = home?.recentlyPlayed.filter(song => !isSongHiddenOnHome(hidden, song)) ?? [];
    const topSongs = home?.topSongs.filter(entry => !isSongHiddenOnHome(hidden, entry.song)) ?? [];
    const topSong = home?.summary.topSong;

    const playFrom = (songs: readonly SongResult[], song: SongResult) => playback.playTrack(song, [...songs]);
    const hide = (song: SongResult) => {
        useHiddenHomeSongsStore.getState().hideSong(song);
        setStatusMessage({ type: 'info', text: t('libraryList.removedFromHome') });
    };

    return (
        <div
            data-library-home="list"
            data-list-for-you
            data-ponder-page-scope="none"
            inert={!isInteractive || undefined}
            className={`fixed right-0 top-0 flex flex-col overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            {openMix ? (
                <ListMixView mix={openMix} playback={playback} isActive={isInteractive} onBack={() => setOpenMix(null)} />
            ) : (
                <>
                    <header className="flex shrink-0 items-end gap-3 px-5 pb-3">
                        <h1 className="min-w-0 flex-1 truncate text-[26px] font-bold leading-tight" data-list-title>{t('libraryList.phoneHome')}</h1>
                        <ListButton
                            name="refresh-home"
                            icon={<RefreshCw size={15} className={isReading ? 'animate-spin' : ''} />}
                            title={t('libraryList.refreshAll')}
                            disabled={isReading}
                            onClick={() => void refreshUnifiedLibrary(true)}
                        />
                    </header>
                    <div className="custom-scrollbar list-scroll min-h-0 flex-1 overflow-y-auto pb-10">
                        <ListLikedShelf
                            sources={liked.sources}
                            selected={liked.selected}
                            onSelect={liked.select}
                            items={likedToday}
                            order={seed}
                            emptyText={liked.emptyText}
                            onPlay={liked.play}
                            action={{ label: t('libraryList.rotateLikedBatch'), icon: <Dices size={17} />, onClick: () => setBatch(current => current + 1) }}
                        />
                        {!home ? (
                            <p className="flex items-center justify-center gap-2 px-6 py-16 text-[13px] opacity-55"><Loader2 size={15} className="animate-spin" aria-hidden />{t('playlist.loading')}</p>
                        ) : (
                            <>
                                <Section name="for-you" title={t('libraryList.forYou')} hint={home.hasHistory && mixes.length > 0 ? t('libraryList.forYouHint') : undefined}>
                                    {!(home.hasHistory && mixes.length > 0) && (
                                        <p className="mx-5 mb-3 flex items-center gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] px-4 py-3 text-[13px]">
                                            <Sparkles size={17} className="shrink-0" style={{ color: 'var(--text-accent)' }} aria-hidden />
                                            <span className="opacity-75">{t('libraryList.forYouColdStart')}</span>
                                        </p>
                                    )}
                                    {mixes.length > 0 ? (
                                        <ShelfRow label={t('libraryList.forYou')}>
                                            {mixes.map(mix => (
                                                <MixCard key={mix.id} mix={mix} onOpen={() => setOpenMix(mix.id)} onPlay={() => playback.playAll(mix.songs)} />
                                            ))}
                                        </ShelfRow>
                                    ) : (
                                        <div className="px-5 text-[13px] text-[color:color-mix(in_srgb,var(--text-primary)_55%,transparent)]">
                                            {isReading ? t('playlist.loading') : <NoSongsNote />}
                                        </div>
                                    )}
                                </Section>
                                {recent.length > 0 && (
                                    <Section name="recently-played" title={t('libraryList.recentlyPlayed')}>
                                        <ShelfRow label={t('libraryList.recentlyPlayed')}>
                                            {recent.map(song => (
                                                <SongTile key={getPlaybackSongKey(song)} song={song} onPlay={() => playFrom(recent, song)} onHide={() => hide(song)} />
                                            ))}
                                        </ShelfRow>
                                    </Section>
                                )}
                                {topSongs.length > 0 && (
                                    <Section name="top-songs" title={t('libraryList.topSongs')} hint={t('libraryList.last30Days')}>
                                        <div className="grid gap-x-5 gap-y-1 px-3 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
                                            {topSongs.map((entry, index) => (
                                                <TopSongRow
                                                    key={getPlaybackSongKey(entry.song)}
                                                    song={entry.song}
                                                    rank={index + 1}
                                                    plays={entry.plays}
                                                    onPlay={() => playFrom(topSongs.map(top => top.song), entry.song)}
                                                />
                                            ))}
                                        </div>
                                    </Section>
                                )}
                                {home.topArtists.length > 0 && (
                                    <Section name="top-artists" title={t('libraryList.topArtists')} hint={t('libraryList.last30Days')}>
                                        <ShelfRow label={t('libraryList.topArtists')} gap={18}>
                                            {home.topArtists.map(artist => {
                                                const mix = mixes.find(candidate => candidate.kind === 'artist' && candidate.artist === artist.name);
                                                return (
                                                    <div key={artist.name} role="listitem" className="shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => (mix ? setOpenMix(mix.id) : playFrom([artist.cover], artist.cover))}
                                                            className="block w-[104px] text-center transition-opacity hover:opacity-80"
                                                        >
                                                            <ListCover url={getSongCoverUrl(artist.cover)} size={104} kind="artist" className="h-[104px] w-[104px]" />
                                                            <span className="mt-2 block truncate text-[13px] font-medium">{artist.name}</span>
                                                            <span className="block truncate text-[12px] opacity-55">{t('libraryList.playCount', { n: artist.plays })}</span>
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </ShelfRow>
                                    </Section>
                                )}
                                {home.hasHistory && (
                                    <Section name="summary" title={t('libraryList.summary')}>
                                        <ListenSummaryPanel
                                            summary={home.summary}
                                            hidesTopSong={Boolean(topSong && isSongHiddenOnHome(hidden, topSong.song))}
                                            onPlayTopSong={song => playFrom(topSongs.map(entry => entry.song), song)}
                                        />
                                    </Section>
                                )}
                            </>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

export default ListForYou;
