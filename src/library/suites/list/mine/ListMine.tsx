import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useListRef } from 'react-window';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ListPlus, Loader2, Play, RefreshCw, Shuffle, SlidersHorizontal } from 'lucide-react';
import type { SongResult } from '../../../../types';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { useCollectionView } from '../../../core/collection/useCollectionView';
import { useCommittedQuery } from '../../../core/shared/useCommittedQuery';
import { useLibrarySessionQuery } from '../../../core/shared/useLibrarySessionQuery';
import { useLibraryAccountProviders } from '../../../core/account/useLibraryAccount';
import { openLoginWindow } from '../../../../components/login/loginWindowStore';
import { rowStatus } from '../../../../components/login/platformRows';
import { useSettingsKitTheme } from '../../../../components/modal/settings/kit';
import { providerDisplayName } from '../../../../i18n/providerName';
import {
    rankRow, refreshUnifiedLibrary, rowNaming, rowSong, setUnifiedLocalLibrary, tierContext, unifiedRows,
} from '../../../../services/unifiedLibrary/unifiedLibrary';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { useOnlineProviderAccountStore } from '../../../../stores/useOnlineProviderAccountStore';
import { useUnifiedLibrarySettingsStore } from '../../../../stores/useUnifiedLibrarySettingsStore';
import { useUnifiedLibraryStore } from '../../../../stores/useUnifiedLibraryStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { rowMatches, withNaming, type LibraryVersion, type UnifiedRow } from '../../../../utils/unifiedLibrary';
import ListFilterInput from '../ListFilterInput';
import { LIST_TITLEBAR_GUTTER, ListButton, ListTabs } from '../ListPageHeader';
import { LIST_TRACK_ROW_HEIGHT, type ListTrackRowProps } from '../ListTrackRow';
import ListTrackTable from '../ListTrackTable';
import { LIST_CONTENT_STYLE } from '../listLayout';
import { useListFocus } from '../useListFocus';
import { useListKeyboard } from '../useListKeyboard';
import ListLikedShelf, { ALL_LIKED, type ShelfItem, type ShelfSource } from './ListLikedShelf';
import ListVersionMarks, { useSourceLabel } from './ListVersionMarks';
import UnifiedOptionsDialog from './UnifiedOptionsDialog';

// src/library/suites/list/mine/ListMine.tsx
// 「我的音乐」：上面是「我的喜欢」（按平台切换的封面横排），下面是把各平台、本地、音乐服务器的歌合成一张的总表。
// 同一首歌只占一行，来源那一格画着它在哪几处有；双击放选好的那一处（音质优先或按顺序，见选项）。
// 怎么合、放哪一处、歌名怎么写都在 services/unifiedLibrary，这里只画和接键。

const SESSION_KEY = 'list:mine';
/** 没读到的过这么久再读，最多这么多次；之后等手动刷新。 */
const READ_RETRY_MS = 15_000;
const READ_RETRIES = 3;
const SORTS = ['recent', 'title', 'artist'] as const;
type Sort = typeof SORTS[number];

/** 一行要显示、要播的东西，算一次。 */
type MineEntry = { row: UnifiedRow; ranked: LibraryVersion[]; song: SongResult; keys: string[] };

const useMineEntries = (): MineEntry[] => {
    // 这几样变了，总表、选哪一处、怎么写就可能变。
    const sources = useUnifiedLibraryStore(state => state.sources);
    const names = useUnifiedLibraryStore(state => state.names);
    const found = useUnifiedLibraryStore(state => state.found);
    const prefer = useUnifiedLibrarySettingsStore(state => state.prefer);
    const order = useUnifiedLibrarySettingsStore(state => state.order);
    const domesticNames = useUnifiedLibrarySettingsStore(state => state.domesticNames);
    const quality = useAudioSettingsStore(state => state.audioQuality);
    const accounts = useSignedInKey();
    return useMemo(() => {
        const context = tierContext();
        return unifiedRows().map(row => {
            const ranked = rankRow(row.versions, context);
            return { row, ranked, song: rowSong(row, ranked), keys: row.versions.map(version => getPlaybackSongKey(version.song)) };
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 服务从 store 读它们；列在这里是为了它们变了就重算
    }, [sources, names, found, prefer, order, domesticNames, quality, accounts]);
};

/** 谁登录着、有哪些歌单：变了就要重读总表。 */
const useSignedInKey = (): string => useOnlineProviderAccountStore(state => (
    Object.entries(state.accounts)
        .filter(([, account]) => account.status === 'authenticated')
        .map(([id, account]) => `${id}:${String(account.user?.id ?? '')}:${account.collections.filter(list => list.isLiked || list.isWholeLibrary).map(list => String(list.id)).join(',')}:${account.collections.length}`)
        .sort()
        .join('|')
));

const ListMine: React.FC<LibraryHomeSurfaceProps> = ({ account, localSongs, localLibraryCatalog, playback, isInteractive, navidromeEnabled }) => {
    const { t, i18n } = useTranslation();
    const { isDaylight } = useSettingsKitTheme();
    const labelOf = useSourceLabel();
    const rootRef = useRef<HTMLDivElement>(null);
    const filterRef = useRef<HTMLInputElement>(null);
    const listRef = useListRef(null);
    const [shelf, setShelf] = useState(ALL_LIKED);
    const [shelfOpen, setShelfOpen] = useState(true);
    const [sort, setSort] = useState<Sort>('recent');
    const [optionsOpen, setOptionsOpen] = useState(false);
    const isActive = isInteractive && !optionsOpen;

    const signedIn = useSignedInKey();
    useEffect(() => setUnifiedLocalLibrary({ songs: localSongs, catalog: localLibraryCatalog }), [localLibraryCatalog, localSongs]);
    useEffect(() => {
        void refreshUnifiedLibrary();
    }, [signedIn, navidromeEnabled]);

    const sourceStates = useUnifiedLibraryStore(state => state.sources);
    const naming = useUnifiedLibraryStore(state => state.naming);
    const matching = useUnifiedLibraryStore(state => state.matching);
    const isReading = Object.values(sourceStates).some(source => source.status === 'loading');
    const failedStates = Object.entries(sourceStates).filter(([, source]) => source.status === 'error');
    const failed = failedStates.filter(([, source]) => source.versions.length === 0).map(([id]) => labelOf(id));
    const partial = failedStates.filter(([, source]) => source.versions.length > 0).map(([id]) => labelOf(id));
    // 平台一时不通（刚启动、刚连上网）：过一会自己再读，读成了就停。
    const retries = useRef({ signedIn, left: READ_RETRIES });
    if (failedStates.length === 0 || retries.current.signedIn !== signedIn) retries.current = { signedIn, left: READ_RETRIES };
    const failedKey = isReading ? '' : failedStates.map(([id]) => id).join(' ');
    useEffect(() => {
        if (!failedKey || retries.current.left <= 0) return undefined;
        const timer = window.setTimeout(() => {
            retries.current.left -= 1;
            void refreshUnifiedLibrary();
        }, READ_RETRY_MS);
        return () => window.clearTimeout(timer);
    }, [failedKey]);

    const entries = useMineEntries();
    const { query, setQuery } = useLibrarySessionQuery(SESSION_KEY);
    const committedQuery = useCommittedQuery(query);

    // —— 我的喜欢 ——
    const { providers } = useLibraryAccountProviders(account);
    const shelfSources = useMemo<ShelfSource[]>(() => {
        const extra = ['local', 'navidrome'].filter(id => (sourceStates[id]?.versions.length ?? 0) > 0);
        return [
            ...providers.map(provider => {
                const status = rowStatus(provider);
                const state = sourceStates[provider.providerId];
                return {
                    id: provider.providerId,
                    label: providerDisplayName(t, provider, provider.providerId),
                    count: state?.versions.length ?? 0,
                    signedOut: status === 'signed-out' || status === 'ran-out',
                    isLoading: state?.status === 'loading',
                };
            }),
            ...extra.map(id => ({ id, label: labelOf(id), count: sourceStates[id].versions.length, signedOut: false, isLoading: false })),
        ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labelOf 每次渲染都是新函数，只随语言变
    }, [providers, sourceStates, i18n.language]);
    // 选着的平台登出了、没了：回到全部。
    const shownShelf = shelf === ALL_LIKED || shelfSources.some(source => source.id === shelf && !source.signedOut) ? shelf : ALL_LIKED;

    const shelfItems = useMemo<ShelfItem[]>(() => {
        const item = (entry: MineEntry, song: SongResult): ShelfItem => ({
            id: entry.row.id, song, keys: entry.keys, matches: wanted => rowMatches(entry.row, wanted, song.name),
        });
        if (shownShelf === ALL_LIKED) {
            // 哪个平台都没有点过喜欢的：整张总表就是。
            const liked = entries.filter(entry => entry.row.liked.size > 0);
            return (liked.length > 0 ? liked : entries).map(entry => item(entry, entry.song));
        }
        // 一个平台：照它自己的先后，没有「喜欢」的（本地、没有这张歌单的平台）就是它的全部。
        const state = sourceStates[shownShelf];
        if (!state) return [];
        const byKey = new Map(entries.flatMap(entry => entry.row.versions.map(version => [version.key, entry] as const)));
        const versions = state.liked.size > 0 ? state.versions.filter(version => state.liked.has(version.key)) : state.versions;
        const seen = new Set<string>();
        return versions.flatMap(version => {
            const entry = byKey.get(version.key);
            if (!entry || seen.has(entry.row.id)) return [];
            seen.add(entry.row.id);
            // 在这一排里点，放的仍是选好的那一处；封面用这个平台自己的。
            return [item(entry, { ...withNaming(version.song, rowNaming(entry.row.versions)) })];
        });
    }, [entries, shownShelf, sourceStates]);
    const entryById = useMemo(() => new Map(entries.map(entry => [entry.row.id, entry])), [entries]);
    const playShelf = (pressed: ShelfItem, items: readonly ShelfItem[]) => {
        const songs = items.flatMap(entry => entryById.get(entry.id)?.song ?? []);
        const song = entryById.get(pressed.id)?.song;
        if (song) playback.playTrack(song, songs);
    };
    const selectShelf = (source: string, pressed: HTMLElement) => {
        if (shelfSources.find(candidate => candidate.id === source)?.signedOut) openLoginWindow(source, pressed);
        else setShelf(source);
    };

    // —— 总表 ——
    const shown = useMemo(() => {
        const matched = committedQuery.trim() ? entries.filter(entry => rowMatches(entry.row, committedQuery, entry.song.name)) : entries;
        if (sort === 'recent') return matched;
        const collator = new Intl.Collator(i18n.language, { numeric: true, sensitivity: 'base' });
        const textOf = (entry: MineEntry) => (sort === 'title' ? entry.song.name : entry.song.artists[0]?.name ?? '');
        return [...matched].sort((left, right) => collator.compare(textOf(left), textOf(right)));
    }, [committedQuery, entries, i18n.language, sort]);
    const songs = useMemo(() => shown.map(entry => entry.song), [shown]);
    const view = useCollectionView({ tracks: songs, committedQuery: '' });
    const focus = useListFocus(SESSION_KEY, view);
    const entryAtRow = (row: number) => {
        const index = focus.rowDisplayIndexes[row];
        return index === undefined ? undefined : shown[index];
    };
    const playRow = (row: number) => {
        const entry = entryAtRow(row);
        if (!entry) return;
        focus.focusRow(row);
        playback.playTrack(entry.song, songs);
    };
    const playVersion = (entry: MineEntry, version: LibraryVersion) => {
        const song = withNaming(version.song, rowNaming(entry.row.versions));
        playback.playTrack(song, songs.map(other => (other === entry.song ? song : other)));
    };

    useListKeyboard({
        isActive,
        rowCount: focus.rowKeys.length,
        pageSize: Math.max(1, Math.floor((rootRef.current?.clientHeight ?? 700) / LIST_TRACK_ROW_HEIGHT) - 8),
        moveFocus: focus.moveFocus,
        onPlayFocused: () => { if (focus.focusedRow >= 0) playRow(focus.focusedRow); },
        onEscape: () => {
            if (query) setQuery('');
            else filterRef.current?.blur();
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

    const rowProps = useMemo<ListTrackRowProps>(() => ({
        tracks: view.displayTracks,
        rowDisplayIndexes: focus.rowDisplayIndexes,
        rowKeys: focus.rowKeys,
        focusedRow: focus.focusedRow,
        pendingKeys: new Set<string>(),
        showSource: true,
        showCover: true,
        removeLabel: '',
        renderSource: index => {
            const entry = shown[index];
            return entry ? <ListVersionMarks ranked={entry.ranked} onPlay={version => playVersion(entry, version)} /> : null;
        },
        rowSongKeys: index => shown[index]?.keys ?? [],
        onFocusRow: focus.focusRow,
        onPlayRow: playRow,
        onTogglePlayback: playback.togglePlayback ? () => playback.togglePlayback?.() : undefined,
        onEnqueueRow: row => {
            const entry = entryAtRow(row);
            if (entry) playback.enqueueTrack(entry.song);
        },
        canSaveTrack: track => Boolean(playback.pickPlaylistFor && (playback.canPickPlaylistFor?.(track) ?? true)),
        onSaveRow: playback.pickPlaylistFor ? row => {
            const entry = entryAtRow(row);
            if (entry) playback.pickPlaylistFor?.([entry.song]);
        } : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 行上的回调每次渲染都是新函数，但只读当前的焦点与总表
    }), [focus.focusRow, focus.focusedRow, focus.rowDisplayIndexes, focus.rowKeys, playback, shown, view.displayTracks]);

    const merged = entries.filter(entry => new Set(entry.row.versions.map(version => version.source)).size > 1).length;
    const status = [
        t('libraryList.trackCount', { n: entries.length.toLocaleString() }),
        merged > 0 ? t('libraryList.mergedCount', { n: merged.toLocaleString() }) : '',
        isReading ? t('libraryList.reading') : '',
        naming ? t('libraryList.namingProgress', { done: naming.done, total: naming.total }) : '',
        matching ? t('libraryList.matchingProgress', { done: matching.done, total: matching.total }) : '',
        failed.length > 0 ? t('libraryList.readFailed', { names: failed.join('、') }) : '',
        partial.length > 0 ? t('libraryList.readPartly', { names: partial.join('、') }) : '',
    ].filter(Boolean).join(' · ');
    const emptyText = committedQuery.trim()
        ? t('home.gridSearchNoResults')
        : isReading ? t('playlist.loading')
            : failed.length > 0 ? t('libraryList.mineFailed', { names: failed.join('、') })
                : t(signedIn ? 'libraryList.mineNoSongs' : 'libraryList.mineEmpty');
    const canPlay = songs.length > 0;

    return (
        <div
            ref={rootRef}
            data-library-home="list"
            data-list-mine
            data-ponder-page-scope="none"
            inert={!isInteractive || undefined}
            className={`fixed right-0 top-0 flex flex-col overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            <header className="flex shrink-0 items-end gap-3 px-5 pb-3 max-sm:gap-2 max-sm:px-4">
                <div className="min-w-0 flex-1">
                    <h1 className="truncate text-[26px] font-bold leading-tight" data-list-title>{t('libraryList.myMusic')}</h1>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] opacity-55" data-list-mine-status>
                        {(isReading || naming || matching) && <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden />}
                        <span className="truncate">{status}</span>
                    </p>
                </div>
                <ListButton
                    name="toggle-shelf"
                    icon={<ChevronDown size={17} className={`transition-transform ${shelfOpen ? 'rotate-180' : ''}`} />}
                    title={t(shelfOpen ? 'libraryList.hideLiked' : 'libraryList.showLiked')}
                    pressed={shelfOpen}
                    onClick={() => setShelfOpen(open => !open)}
                />
                <ListButton name="refresh-mine" icon={<RefreshCw size={15} className={isReading ? 'animate-spin' : ''} />} title={t('options.refresh')} disabled={isReading} onClick={() => void refreshUnifiedLibrary(true)} />
                <ListButton name="mine-options" iconOnlyOnPhone icon={<SlidersHorizontal size={16} />} onClick={() => setOptionsOpen(true)}>{t('libraryList.optionsButton')}</ListButton>
            </header>
            {shelfOpen && (
                <ListLikedShelf
                    sources={shelfSources}
                    selected={shownShelf}
                    onSelect={selectShelf}
                    items={shelfItems}
                    emptyText={shelfSources.find(source => source.id === shownShelf)?.isLoading || (shownShelf === ALL_LIKED && isReading)
                        ? t('playlist.loading')
                        : t('libraryList.likedEmpty')}
                    onPlay={playShelf}
                />
            )}
            <div className="flex shrink-0 items-center gap-2 px-5 pb-3 pt-4 max-sm:flex-wrap max-sm:gap-y-2 max-sm:px-4">
                <ListButton name="play" primary icon={<Play size={16} fill="currentColor" />} disabled={!canPlay} onClick={() => playback.playAll(songs)}>{t('libraryList.playAll')}</ListButton>
                <ListButton name="shuffle" icon={<Shuffle size={16} />} disabled={!canPlay} onClick={() => playback.playAll(songs, { shuffle: true })}>{t('libraryList.shuffle')}</ListButton>
                <ListButton name="enqueue" icon={<ListPlus size={17} />} title={t('libraryList.enqueueAll')} disabled={!canPlay} onClick={() => playback.enqueueAll(songs)} />
                <span className="min-w-2 flex-1 max-sm:hidden" />
                <ListTabs
                    label={t('libraryList.sort')}
                    tabs={SORTS.map(key => ({ key, label: t(`libraryList.sort_${key}`), active: key === sort }))}
                    onSelect={key => setSort(SORTS.find(candidate => candidate === key) ?? 'recent')}
                />
                <ListFilterInput value={query} onChange={setQuery} inputRef={filterRef} />
            </div>
            <ListTrackTable label={t('libraryList.myMusic')} rowProps={rowProps} listRef={listRef} emptyText={emptyText} />
            <UnifiedOptionsDialog isOpen={optionsOpen} isDaylight={isDaylight} onClose={() => setOptionsOpen(false)} />
        </div>
    );
};

export default ListMine;
