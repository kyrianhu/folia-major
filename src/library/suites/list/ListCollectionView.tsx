import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useIsPresent } from 'framer-motion';
import { useListRef } from 'react-window';
import { useTranslation } from 'react-i18next';
import { Heart, ListPlus, Loader2, Play, RefreshCw, Shuffle } from 'lucide-react';
import type { SongResult } from '../../../types';
import type { LibraryActionId, LibraryCollectionSurfaceProps } from '../../core/suite/suite.contract';
import { resolveDeclaredMutationActions } from '../../core/suite/librarySuites';
import { collectionKey } from '../../core/collection/collectionIdentity';
import { resolveCollectionSyncCounts } from '../../core/collection/collectionProgress';
import { buildCoreSurfaceParams, buildGridSurfaceState, runGridSurfaceAction } from '../../core/collection/collectionSurface';
import { useCollectionResourceState } from '../../core/collection/resource/useCollectionResourceState';
import { useCollectionView } from '../../core/collection/useCollectionView';
import { useCollectionActions } from '../../core/collection/mutations/useCollectionActions';
import { useCollectionMutationSnapshot } from '../../core/collection/mutations/useCollectionMutations';
import { useCommittedQuery } from '../../core/shared/useCommittedQuery';
import { useLibrarySessionQuery } from '../../core/shared/useLibrarySessionQuery';
import { useLocalTrackSortStore } from '../../core/directory/useLocalTrackSortStore';
import { resolveTrackAlbumLink, type TrackArtistLink } from '../../core/shared/trackLinks';
import { canResolveSongCatalogRef } from '../../../services/onlineMusic/catalogRefs';
import { omni } from '../../../services/onlineMusic/omni';
import { useGridSurfaceRegistration } from '../../../hooks/useGridSurfaceRegistration';
import { getPlaybackSourceRef } from '../../../utils/appPlaybackGuards';
import { getSongCoverUrl } from '../../../services/onlineMusic/songMetadata';
import { LocalTrackSortDirectionButton, LocalTrackSortMenu } from '../../../components/shared/LocalTrackSortMenu';
import ConfirmDialog from '../../../components/shared/ConfirmDialog';
import TextInputDialog from '../../../components/shared/TextInputDialog';
import ListCover from './ListCover';
import ListFilterInput from './ListFilterInput';
import ListMenu, { type ListMenuItem } from './ListMenu';
import ListTrackTable from './ListTrackTable';
import { LIST_TRACK_ROW_HEIGHT, type ListTrackRowProps } from './ListTrackRow';
import { LIST_TITLEBAR_GUTTER, ListBackButton, ListButton } from './ListPageHeader';
import { LIST_CONTENT_STYLE } from './listLayout';
import { useDomesticTracks } from './useDomesticTracks';
import { useListFocus } from './useListFocus';
import { useListKeyboard } from './useListKeyboard';
import { useListShellStore } from './listShellStore';

// src/library/suites/list/ListCollectionView.tsx
// 集合详情（歌单、专辑、本地文件夹、Folia 聚合歌单、Navidrome……）：页头是封面、名字、来源与首数、播放 / 随机 / 入队、
// 筛选框和「更多」，下面是歌曲表格。数据、筛选、排序、变更都来自 Library Core，与别的界面是同一份；这里只画和接键。

/** 两首以上来自不同来源（平台、本地、Navidrome）时才显示「来源」那一列。 */
const mixesSources = (tracks: readonly SongResult[]): boolean => {
    let first: string | null = null;
    for (const track of tracks) {
        const ref = getPlaybackSourceRef(track);
        const key = ref.kind === 'online' ? `online:${ref.providerId}` : ref.kind;
        if (first === null) first = key;
        else if (first !== key) return true;
    }
    return false;
};

const ListCollectionView: React.FC<LibraryCollectionSurfaceProps> = ({
    collection,
    resource,
    playback: port,
    mutations,
    localSongs,
    isDaylight,
    isInteractive,
    onBack,
    onDone,
    onOpenAlbum,
    onOpenArtist,
    onPopTo,
    onStatusMessage,
    declaredActions,
}) => {
    const { t } = useTranslation();
    const isPresent = useIsPresent();
    const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
    const isActive = isInteractive && isPresent && dialog === null;
    const listRef = useListRef(null);
    const filterRef = useRef<HTMLInputElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const sessionKey = collectionKey(collection);

    // 侧栏要知道现在打开的是哪个集合、怎么退回首页。
    const popToHomeRef = useRef<() => void>(() => {});
    popToHomeRef.current = () => (onPopTo ? onPopTo(0) : onBack());
    useEffect(() => {
        const pop = () => popToHomeRef.current();
        useListShellStore.getState().enterLayer(collection, pop);
        return () => useListShellStore.getState().leaveLayer(pop);
    }, [collection]);

    const { snapshot } = useCollectionResourceState(resource);
    const tracks = useDomesticTracks(snapshot?.tracks);
    const { query, setQuery } = useLibrarySessionQuery(sessionKey);
    const committedQuery = useCommittedQuery(query);
    const mutationSnapshot = useCollectionMutationSnapshot(mutations);

    const supportsLocalTrackSorting = collection.source === 'local' && collection.type === 'folder';
    const sortField = useLocalTrackSortStore(state => state.field);
    const sortDirection = useLocalTrackSortStore(state => state.direction);
    const setSortField = useLocalTrackSortStore(state => state.setField);
    const setSortDirection = useLocalTrackSortStore(state => state.setDirection);
    const localSongsById = useMemo(() => new Map(localSongs.map(song => [song.id, song])), [localSongs]);
    const localSort = useMemo(() => (
        supportsLocalTrackSorting ? { songsById: localSongsById, field: sortField, direction: sortDirection } : null
    ), [localSongsById, sortDirection, sortField, supportsLocalTrackSorting]);

    const view = useCollectionView({ tracks, committedQuery, localSort });
    // 固定的那张歌单存的是内部名字，界面上叫「我喜欢的音乐」。
    const displayTitle = mutationSnapshot.branches.isFoliaFavoritesCollection
        ? t('localMusic.favoritePlaylist')
        : mutationSnapshot.renamedTo ?? collection.name;
    const actions = useCollectionActions({ resource, snapshot, view, port, collectionType: collection.type, collectionName: displayTitle });
    const focus = useListFocus(sessionKey, view);
    const trackAtRow = (row: number) => {
        const displayIndex = focus.rowDisplayIndexes[row];
        return displayIndex === undefined ? undefined : view.displayTracks[displayIndex];
    };

    const surfaceParams = buildCoreSurfaceParams({
        declaredActions,
        supportsLocalTrackSorting,
        canReloadOnlineCollection: actions.capabilities.reload.enabled,
        filteredTrackCount: view.contextTracks.length,
        isFilterActive: view.isFilterActive,
        sortField,
        sortDirection,
        playFiltered: actions.playScope,
        shufflePlayFiltered: actions.shuffleScope,
        enqueueFiltered: actions.enqueueScope,
        setSortField,
        setSortDirection,
        reloadOnlineCollection: actions.reload,
        mutationSnapshot,
        mutations,
    });
    useGridSurfaceRegistration({
        isInteractive: isActive,
        getState: () => buildGridSurfaceState(surfaceParams),
        run: action => runGridSurfaceAction(action, surfaceParams),
    });

    const mutationCapabilities = mutationSnapshot.capabilities;
    const offered = useMemo(
        () => new Set(mutations ? resolveDeclaredMutationActions(declaredActions, mutationCapabilities) : []),
        [declaredActions, mutationCapabilities, mutations],
    );
    const offers = (action: LibraryActionId) => offered.has(action);
    const isDaily = mutationSnapshot.branches.isDailyRecommendationsCollection;
    const isLocalFolder = mutationSnapshot.branches.isLocalFolderCollection;
    const pendingKeys = useMemo(() => new Set(mutationSnapshot.pendingEntryKeys), [mutationSnapshot.pendingEntryKeys]);

    const isMountedRef = useRef(false);
    useEffect(() => {
        isMountedRef.current = true;
        return () => { isMountedRef.current = false; };
    }, []);

    const removeRow = async (row: number) => {
        const entryKey = focus.rowKeys[row];
        const track = trackAtRow(row);
        if (!mutations || !entryKey || !track) return;
        try {
            const result = await mutations.removeEntry({ entryKey, track });
            if (!isMountedRef.current || result.ok) return;
            if (result.reason === 'limit-reached') {
                onStatusMessage?.({ type: 'info', text: t('home.noMoreDailyRecommendations'), nonce: Date.now() });
            } else if (result.reason === 'failed' && isDaily) {
                onStatusMessage?.({ type: 'error', text: t('home.dislikeRecommendationFailed'), nonce: Date.now() });
            }
        } catch (error) {
            console.error('[ListCollectionView] removing a track failed', error);
        }
    };

    const canOpenAlbum = declaredActions.actions.includes('open-album');
    const canOpenArtist = declaredActions.actions.includes('open-artist');
    const openAlbumAt = (row: number) => {
        const track = trackAtRow(row);
        const link = track ? resolveTrackAlbumLink(track, canResolveSongCatalogRef) : null;
        if (!track || !link) return;
        focus.focusRow(row);
        onOpenAlbum(link.targetId, { ...link.album }, track);
    };
    const openArtistAt = (row: number, link: TrackArtistLink) => {
        const track = trackAtRow(row);
        if (!track || link.targetId === undefined) return;
        focus.focusRow(row);
        onOpenArtist(link.targetId, { ...link.artist }, track);
    };
    const playRow = (row: number) => {
        const track = trackAtRow(row);
        if (!track) return;
        focus.focusRow(row);
        actions.playTrack(track);
    };

    useListKeyboard({
        isActive,
        rowCount: focus.rowKeys.length,
        pageSize: Math.max(1, Math.floor((rootRef.current?.clientHeight ?? 700) / LIST_TRACK_ROW_HEIGHT) - 5),
        moveFocus: focus.moveFocus,
        onPlayFocused: () => { if (focus.focusedRow >= 0) playRow(focus.focusedRow); },
        onEscape: () => {
            if (query) setQuery('');
            else if (document.activeElement === filterRef.current) filterRef.current?.blur();
            else onBack();
        },
        onFocusFilter: () => filterRef.current?.select(),
    });

    useEffect(() => {
        if (focus.focusedRow < 0) return undefined;
        const frame = window.requestAnimationFrame(() => {
            listRef.current?.scrollToRow({ index: focus.focusedRow, align: 'smart', behavior: 'instant' });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [focus.focusedRow, listRef]);

    const isAlbum = collection.type === 'album';
    const showSource = useMemo(() => mixesSources(tracks), [tracks]);
    const canRemove = offers('remove-entry');
    const canMatch = offers('match-song');
    const removeLabel = t(isDaily ? 'libraryTui.hintDislike' : 'libraryList.removeFromList').replace(/^Del\s*/, '');
    const rowProps = useMemo<ListTrackRowProps>(() => ({
        tracks: view.displayTracks,
        rowDisplayIndexes: focus.rowDisplayIndexes,
        rowKeys: focus.rowKeys,
        focusedRow: focus.focusedRow,
        pendingKeys,
        showSource,
        showCover: !isAlbum,
        removeLabel,
        onFocusRow: focus.focusRow,
        onPlayRow: playRow,
        onTogglePlayback: port.togglePlayback ? () => port.togglePlayback?.() : undefined,
        onEnqueueRow: row => {
            const track = trackAtRow(row);
            if (track) actions.enqueueTrack(track);
        },
        canSaveTrack: actions.canSaveTrackToPlaylist,
        onSaveRow: row => {
            const track = trackAtRow(row);
            if (track) actions.saveTrackToPlaylist(track);
        },
        onMatchRow: canMatch ? row => {
            const track = trackAtRow(row);
            if (track) void mutations?.matchSong(track);
        } : undefined,
        onRemoveRow: canRemove ? row => void removeRow(row) : undefined,
        onOpenAlbumRow: canOpenAlbum && !isAlbum ? openAlbumAt : undefined,
        onOpenArtistRow: canOpenArtist ? openArtistAt : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 行上的回调每次渲染都是新函数，但只读当前的焦点、视图与控制器
    }), [actions, canMatch, canOpenAlbum, canOpenArtist, canRemove, focus.focusRow, focus.focusedRow, focus.rowDisplayIndexes, focus.rowKeys, isAlbum, mutations, pendingKeys, port, removeLabel, showSource, view.displayTracks]);

    const isLoading = !snapshot || snapshot.status === 'idle' || snapshot.status === 'loading';
    const emptyText = snapshot?.error && !view.isFilterActive
        ? (snapshot.error.kind === 'not-public' ? t('playlist.loadNotPublic') : t('playlist.loadFailed', { error: snapshot.error.message }))
        : isLoading
            ? t('playlist.loading')
            : view.isFilterActive ? t('home.gridSearchNoResults') : t('libraryList.empty');

    const total = snapshot?.detail?.trackCount ?? collection.trackCount;
    const counts = resolveCollectionSyncCounts(tracks.length, total);
    const sync = snapshot?.sync ?? { status: 'none' as const };
    const sourceName = collection.source === 'online'
        ? omni.getProviderLabel(collection.providerId)
        : collection.source === 'navidrome' ? t('search.sourceNavidrome')
            : mutationSnapshot.branches.isLocalPlaylistCollection ? t('home.foliaPlaylist') : t('search.sourceLocal');
    const byline = collection.artists?.map(artist => artist.name).filter(Boolean).join(' / ') || collection.creator?.nickname || '';
    const coverUrl = collection.coverUrl || (tracks[0] ? getSongCoverUrl(tracks[0]) : undefined);

    const deleteLabel = isLocalFolder ? t('localMusic.delete') : t('localMusic.deletePlaylist');
    const menu: ListMenuItem[] = [];
    const addMenu = (action: LibraryActionId, label: string, onSelect: () => void, extra?: Partial<ListMenuItem>) => {
        if (offers(action)) menu.push({ id: action, label, onSelect, disabled: mutationSnapshot.sourceActionPending, ...extra });
    };
    addMenu('save-to-folia', t('libraryList.saveToFolia'), () => void mutations?.saveToFolia());
    addMenu('refresh-from-origin', t('libraryList.refreshFromOrigin'), () => void mutations?.refreshFromOrigin());
    addMenu('organize-song-info', t('localMusic.organizeSongInfo'), () => void mutations?.organizeSongInfo());
    addMenu('edit-entity', t('libraryList.editEntity'), () => void mutations?.editEntity());
    addMenu('set-cover', t('libraryList.setCover'), () => void mutations?.setCover());
    addMenu('reorder-playlist', t('libraryList.reorder'), () => void mutations?.reorderPlaylist());
    addMenu('export-playlist', t('libraryList.exportPlaylist'), () => void mutations?.exportPlaylist());
    addMenu('resync-folder', t('libraryList.rescanFolder'), () => void mutations?.resyncFolder());
    addMenu('resync-all-folders', t('libraryList.rescanAll'), () => void mutations?.resyncAllFolders());
    addMenu('rename', t('libraryTui.rename'), () => setDialog('rename'));
    addMenu('delete-collection', deleteLabel, () => setDialog('delete'), { danger: true });

    const isOnlineAlbum = mutationSnapshot.branches.isOnlineAlbum;
    const subscribeTitle = mutationSnapshot.subscribed
        ? t(isOnlineAlbum ? 'options.unsubscribeAlbum' : 'options.unsubscribePlaylist')
        : t(isOnlineAlbum ? 'options.subscribeAlbum' : 'options.subscribePlaylist');

    return (
        <div
            ref={rootRef}
            data-library-renderer="list"
            data-library-surface="collection"
            data-ponder-page-scope="none"
            className={`fixed right-0 top-0 z-[110] flex flex-col overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            <header className="shrink-0 px-5 pb-3 max-sm:px-4">
                <div className="flex items-end gap-5 max-sm:gap-3">
                    <ListBackButton onClick={onDone} />
                    <ListCover url={coverUrl} size={112} kind={isLocalFolder ? 'folder' : 'collection'} className="h-28 w-28 shadow-lg max-sm:h-20 max-sm:w-20" />
                    <div className="min-w-0 flex-1 pb-1">
                        <p className="text-[12px] opacity-55">{sourceName}</p>
                        <h1 className="mt-0.5 truncate text-[26px] font-bold leading-tight max-sm:text-[20px]" data-list-title>{displayTitle}</h1>
                        <p className="mt-1 truncate text-[13px] opacity-60">
                            {byline ? `${byline} · ` : ''}
                            {counts ? t('libraryTui.loadedOfTotal', counts) : t('libraryTui.loaded', { loaded: tracks.length.toLocaleString() })}
                            {sync.status === 'syncing' ? ` · ${t('playlist.loading')}` : ''}
                        </p>
                        {sync.status === 'interrupted' && (
                            <button type="button" onClick={actions.resumeSync} className="mt-1 text-[12px] underline" title={t('playlist.syncFailedHint', { error: sync.message })}>
                                {`${t('playlist.syncInterrupted')} · ${t('ui.retry')}`}
                            </button>
                        )}
                    </div>
                </div>
                <div className="mt-4 flex items-center gap-2 max-sm:flex-wrap max-sm:gap-y-2">
                    <ListButton name="play" primary icon={<Play size={16} fill="currentColor" />} disabled={!actions.capabilities.scope.enabled} onClick={actions.playScope}>
                        {t('libraryList.playAll')}
                    </ListButton>
                    <ListButton name="shuffle" icon={<Shuffle size={16} />} disabled={!actions.capabilities.scope.enabled} onClick={actions.shuffleScope}>
                        {t('libraryList.shuffle')}
                    </ListButton>
                    <ListButton name="enqueue" icon={<ListPlus size={17} />} title={t('libraryList.enqueueAll')} disabled={!actions.capabilities.scope.enabled} onClick={actions.enqueueScope} />
                    {offers('subscribe') && (
                        <ListButton
                            name="subscribe"
                            icon={mutationSnapshot.subscribing
                                ? <Loader2 size={16} className="animate-spin" />
                                : <Heart size={16} fill={mutationSnapshot.subscribed ? 'currentColor' : 'none'} />}
                            title={subscribeTitle}
                            pressed={Boolean(mutationSnapshot.subscribed)}
                            disabled={mutationSnapshot.subscribing}
                            onClick={() => void mutations?.toggleSubscribe()}
                        />
                    )}
                    {actions.capabilities.reload.supported && (
                        <ListButton
                            name="reload"
                            icon={<RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />}
                            title={t('playlist.reload')}
                            disabled={!actions.capabilities.reload.enabled}
                            onClick={actions.reload}
                        />
                    )}
                    <ListMenu items={menu} />
                    <span className="min-w-2 flex-1 max-sm:hidden" />
                    {supportsLocalTrackSorting && (
                        <span className="flex shrink-0 items-center">
                            <LocalTrackSortMenu field={sortField} onFieldChange={setSortField} />
                            <LocalTrackSortDirectionButton direction={sortDirection} onDirectionChange={setSortDirection} />
                        </span>
                    )}
                    <ListFilterInput value={query} onChange={setQuery} inputRef={filterRef} />
                </div>
                {offers('daily-date') && mutationSnapshot.dailyHistoryDates.length > 0 && (
                    <div className="mt-3 flex gap-1.5 overflow-x-auto" role="group" aria-label={t('home.recommendationDate')}>
                        {['', ...mutationSnapshot.dailyHistoryDates].map(date => (
                            <button
                                key={date || 'today'}
                                type="button"
                                aria-pressed={date === mutationSnapshot.dailyDate}
                                disabled={isLoading}
                                onClick={() => void mutations?.setDailyDate(date)}
                                className={`shrink-0 rounded-full px-3 py-1 text-[12px] tabular-nums ${date === mutationSnapshot.dailyDate ? 'bg-[color-mix(in_srgb,var(--text-primary)_14%,transparent)] font-semibold' : 'opacity-60 hover:opacity-100'}`}
                            >
                                {date || t('home.todayRecommendations')}
                            </button>
                        ))}
                    </div>
                )}
            </header>
            <ListTrackTable label={displayTitle} rowProps={rowProps} listRef={listRef} emptyText={emptyText} />
            <TextInputDialog
                isOpen={dialog === 'rename'}
                title={t('libraryTui.renamePrompt')}
                initialValue={displayTitle}
                isDaylight={isDaylight}
                onClose={() => setDialog(null)}
                onConfirm={async value => {
                    const result = await mutations?.rename(value);
                    if (isMountedRef.current && result?.ok) setDialog(null);
                }}
            />
            <ConfirmDialog
                isOpen={dialog === 'delete'}
                title={deleteLabel}
                description={isLocalFolder
                    ? t(collection.name.replace(/\\/g, '/').includes('/') ? 'localMusic.deleteSubfolderMessage' : 'localMusic.deleteRootFolderMessage', { folderName: collection.name })
                    : t('libraryTui.confirmDelete', { name: displayTitle })}
                confirmVariant="danger"
                isDaylight={isDaylight}
                onClose={() => setDialog(null)}
                onConfirm={() => {
                    setDialog(null);
                    void mutations?.deleteCollection().then(result => {
                        if (isMountedRef.current && result.ok) onBack();
                    });
                }}
            />
        </div>
    );
};

export default ListCollectionView;
