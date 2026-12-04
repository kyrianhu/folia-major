import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useIsPresent } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Disc3, Play, RefreshCw, Shuffle } from 'lucide-react';
import type { LibraryArtistSurfaceProps } from '../../core/suite/suite.contract';
import type { LibraryHomeCard } from '../../core/home/homeModel.contract';
import type { LibraryArtistAlbum } from '../../core/artist/artist.contract';
import { useArtistResourceState } from '../../core/artist/useArtistResourceState';
import { useArtistView } from '../../core/artist/useArtistView';
import { useLibraryArtistSurfaceRegistration } from '../../core/artist/useLibraryArtistSurfaceRegistration';
import { artistSongEntryKey } from '../../core/artist/artistSurface';
import { resolveTrackAlbumLink } from '../../core/shared/trackLinks';
import { canResolveSongCatalogRef } from '../../../services/onlineMusic/catalogRefs';
import { setStatusMessage } from '../../../stores/useStatusMessageStore';
import ListCardGrid from './ListCardGrid';
import ListCover from './ListCover';
import ListFilterInput from './ListFilterInput';
import ListTrackRow, { LIST_TRACK_ROW_HEIGHT, type ListTrackRowProps } from './ListTrackRow';
import { LIST_TITLEBAR_GUTTER, ListBackButton, ListButton } from './ListPageHeader';
import { LIST_CONTENT_STYLE } from './listLayout';
import { useListKeyboard } from './useListKeyboard';
import { useListShellStore } from './listShellStore';

// src/library/suites/list/ListArtistView.tsx
// 歌手页：头像、名字、简介，热门歌曲（与集合页同一种行），专辑的封面格子。数据是宿主持有的歌手资源。

const NO_PENDING: ReadonlySet<string> = new Set();

const ListArtistView: React.FC<LibraryArtistSurfaceProps> = ({
    collection, resource, playback, isInteractive, declaredActions, onEditEntity, onOpenCollection, onBack, onDone, onOpenAlbum, onOpenArtist, onPopTo,
}) => {
    const { t } = useTranslation();
    const isPresent = useIsPresent();
    const filterRef = useRef<HTMLInputElement>(null);
    const [focusedRow, setFocusedRow] = useState(-1);
    const [bioOpen, setBioOpen] = useState(false);

    const popToHomeRef = useRef<() => void>(() => {});
    popToHomeRef.current = () => (onPopTo ? onPopTo(0) : onBack());
    useEffect(() => {
        const pop = () => popToHomeRef.current();
        useListShellStore.getState().enterLayer(collection, pop);
        return () => useListShellStore.getState().leaveLayer(pop);
    }, [collection]);

    const { snapshot } = useArtistResourceState(resource);
    const view = useArtistView({ collection, resource, snapshot, playback, declaredActions, onEditEntity, onOpenAlbum, onOpenCollection, setStatus: setStatusMessage });
    const { actions, offers, topSongs, shownAlbums } = view;
    const isActive = isInteractive && isPresent;
    useLibraryArtistSurfaceRegistration({ isInteractive: isActive, getState: view.surfaceState, run: view.runSurface });

    const playRow = (row: number) => {
        const song = topSongs[row];
        if (song) actions.playSong(song);
    };
    useListKeyboard({
        isActive,
        rowCount: topSongs.length,
        pageSize: 5,
        moveFocus: resolve => setFocusedRow(current => Math.max(0, Math.min(resolve(current), topSongs.length - 1))),
        onPlayFocused: () => playRow(focusedRow),
        onEscape: () => {
            if (view.query) view.setQuery('');
            else if (document.activeElement === filterRef.current) filterRef.current?.blur();
            else onBack();
        },
        onFocusFilter: () => filterRef.current?.select(),
    });

    const status = snapshot?.status ?? 'idle';
    const statusText = status === 'idle' || status === 'loading'
        ? t('playlist.loading')
        : status === 'error' ? t('playlist.loadFailed', { error: snapshot?.error === 'source-unavailable' ? t('search.sourceNavidrome') : collection.name })
            : snapshot?.detail ? null : t('libraryList.empty');
    const detail = snapshot?.detail;

    const rowProps: ListTrackRowProps = {
        tracks: topSongs,
        rowDisplayIndexes: topSongs.map((_, index) => index),
        rowKeys: topSongs.map(artistSongEntryKey),
        focusedRow,
        pendingKeys: NO_PENDING,
        showSource: false,
        showCover: true,
        removeLabel: '',
        onFocusRow: setFocusedRow,
        onPlayRow: playRow,
        onTogglePlayback: playback.togglePlayback ? () => playback.togglePlayback?.() : undefined,
        onEnqueueRow: row => { if (topSongs[row]) actions.enqueueSong(topSongs[row]); },
        canSaveTrack: track => Boolean(playback.pickPlaylistFor && playback.canPickPlaylistFor?.(track)),
        onSaveRow: row => { if (topSongs[row]) playback.pickPlaylistFor?.([topSongs[row]]); },
        onOpenAlbumRow: offers('open-album') ? row => {
            const song = topSongs[row];
            const link = song ? resolveTrackAlbumLink(song, canResolveSongCatalogRef) : null;
            if (song && link) onOpenAlbum(link.targetId, { ...link.album }, song);
        } : undefined,
        onOpenArtistRow: offers('open-artist') ? (row, link) => {
            if (topSongs[row] && link.targetId !== undefined) onOpenArtist(link.targetId, { ...link.artist }, topSongs[row]);
        } : undefined,
    };
    const albumCards = useMemo<LibraryHomeCard[]>(() => shownAlbums.map(album => ({
        id: album.id,
        name: album.name,
        type: 'album',
        coverUrl: album.coverUrl,
        trackCount: album.trackCount,
        description: album.publishedAt ? String(new Date(album.publishedAt).getFullYear()) : undefined,
        raw: album,
    })), [shownAlbums]);

    return (
        <div
            data-library-renderer="list"
            data-library-surface="artist"
            data-ponder-page-scope="none"
            className={`fixed right-0 top-0 z-[110] flex flex-col overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            <div className="custom-scrollbar list-scroll min-h-0 flex-1 overflow-y-auto">
                <header className="flex items-end gap-5 px-5 pb-4 max-sm:gap-3 max-sm:px-4">
                    <ListBackButton onClick={onDone} />
                    <ListCover url={detail?.coverUrl ?? collection.coverUrl} size={128} kind="artist" className="h-32 w-32 shadow-lg max-sm:h-20 max-sm:w-20" />
                    <div className="min-w-0 flex-1 pb-1">
                        <h1 className="truncate text-[28px] font-bold leading-tight max-sm:text-[20px]" data-list-title>{detail?.name ?? collection.name}</h1>
                        {detail?.description && (
                            <button type="button" onClick={() => setBioOpen(open => !open)} aria-expanded={bioOpen} className={`mt-1 max-w-3xl text-left text-[13px] leading-5 opacity-60 ${bioOpen ? '' : 'line-clamp-2'}`}>
                                {detail.description}
                            </button>
                        )}
                        <div className="mt-3 flex items-center gap-2 max-sm:flex-wrap max-sm:gap-y-2">
                            <ListButton name="play" primary icon={<Play size={16} fill="currentColor" />} disabled={!offers('play-scope')} onClick={actions.playScope}>{t('libraryList.playTopSongs')}</ListButton>
                            <ListButton name="shuffle" icon={<Shuffle size={16} />} title={t('libraryList.shuffle')} disabled={!offers('shuffle-scope')} onClick={actions.shuffleScope} />
                            {offers('open-all-songs') && <ListButton name="all-songs" icon={<Disc3 size={16} />} onClick={actions.openAllSongs}>{t('libraryList.allSongs')}</ListButton>}
                            {offers('reload') && <ListButton name="reload" icon={<RefreshCw size={15} />} title={t('playlist.reload')} onClick={actions.reload} />}
                            {offers('edit-entity') && <ListButton name="edit" onClick={actions.editEntity}>{t('libraryList.editEntity')}</ListButton>}
                        </div>
                    </div>
                </header>
                {statusText ? <p className="px-6 py-10 text-[13px] opacity-55" data-list-empty>{statusText}</p> : (
                    <>
                        {topSongs.length > 0 && (
                            <section aria-label={t('libraryTui.artistSongsPane')} style={{ '--list-source-col': '0px' } as React.CSSProperties}>
                                <h2 className="px-5 pb-1 text-[16px] font-semibold">{t('libraryTui.artistSongsPane')}</h2>
                                <div role="listbox" aria-label={t('libraryTui.artistSongsPane')}>
                                    {topSongs.map((song, index) => (
                                        <ListTrackRow
                                            key={artistSongEntryKey(song)}
                                            index={index}
                                            style={{ height: LIST_TRACK_ROW_HEIGHT }}
                                            ariaAttributes={{ 'aria-posinset': index + 1, 'aria-setsize': topSongs.length, role: 'listitem' }}
                                            {...rowProps}
                                        />
                                    ))}
                                </div>
                            </section>
                        )}
                        <section aria-label={t('libraryTui.artistAlbumsPane')} className="pt-6">
                            <div className="flex items-center justify-between px-5 pb-3">
                                <h2 className="text-[16px] font-semibold">{`${t('libraryTui.artistAlbumsPane')} ${view.albums.length || ''}`}</h2>
                                <ListFilterInput value={view.query} onChange={view.setQuery} inputRef={filterRef} />
                            </div>
                            {snapshot?.albumSync.state === 'interrupted' && snapshot.albumSync.reason === 'failed' && (
                                <button type="button" onClick={actions.retryAlbums} className="px-5 pb-3 text-[12px] underline">{`${t('playlist.syncInterrupted')} · ${t('ui.retry')}`}</button>
                            )}
                            <ListCardGrid
                                cards={albumCards}
                                kind="collection"
                                trackCountLabel={count => t('libraryList.trackCount', { n: count.toLocaleString() })}
                                onOpen={card => actions.openAlbum(card.raw as LibraryArtistAlbum)}
                            />
                        </section>
                    </>
                )}
            </div>
        </div>
    );
};

export default ListArtistView;
