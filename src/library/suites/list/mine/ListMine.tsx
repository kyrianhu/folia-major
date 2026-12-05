import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useListRef } from 'react-window';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronLeft, ListPlus, Loader2, Play, RefreshCw, Shuffle, SlidersHorizontal } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { useCollectionView } from '../../../core/collection/useCollectionView';
import { useCommittedQuery } from '../../../core/shared/useCommittedQuery';
import { useLibrarySessionQuery } from '../../../core/shared/useLibrarySessionQuery';
import { useSettingsKitTheme } from '../../../../components/modal/settings/kit';
import { refreshUnifiedLibrary, rowNaming } from '../../../../services/unifiedLibrary/unifiedLibrary';
import { rowMatches, withNaming, type LibraryVersion } from '../../../../utils/unifiedLibrary';
import ListFilterInput from '../ListFilterInput';
import { LIST_TITLEBAR_GUTTER, ListButton, ListTabs } from '../ListPageHeader';
import { LIST_TRACK_ROW_HEIGHT, type ListTrackRowProps } from '../ListTrackRow';
import ListTrackTable from '../ListTrackTable';
import { LIST_CONTENT_STYLE } from '../listLayout';
import { useListFocus } from '../useListFocus';
import { useListKeyboard } from '../useListKeyboard';
import ListLikedShelf from './ListLikedShelf';
import ListVersionMarks from './ListVersionMarks';
import UnifiedOptionsDialog from './UnifiedOptionsDialog';
import { useLikedShelf, useMineEntries, useMineProgress, useSignedInKey, type MineEntry } from './useMineData';

// src/library/suites/list/mine/ListMine.tsx
// 「我的音乐」：上面是「我的喜欢」（按平台切换的封面横排），下面是把各平台、本地、音乐服务器的歌合成一张的总表。
// 同一首歌只占一行，来源那一格画着它在哪几处有；双击放选好的那一处（音质优先或按顺序，见选项）。
// 数据在 useMineData，这里只画和接键。手机上它是「资料库 → 歌曲」那一页：没有喜欢那一排（在主页），左上角是返回。

const SESSION_KEY = 'list:mine';
const SORTS = ['recent', 'title', 'artist'] as const;
type Sort = typeof SORTS[number];

type ListMineProps = LibraryHomeSurfaceProps & {
    /** 手机排法：资料库里的「歌曲」一页。 */
    phone?: boolean;
    onBack?: () => void;
};

const ListMine: React.FC<ListMineProps> = ({ account, playback, isInteractive, phone = false, onBack }) => {
    const { t, i18n } = useTranslation();
    const { isDaylight } = useSettingsKitTheme();
    const rootRef = useRef<HTMLDivElement>(null);
    const filterRef = useRef<HTMLInputElement>(null);
    const listRef = useListRef(null);
    const [shelfOpen, setShelfOpen] = useState(true);
    const [sort, setSort] = useState<Sort>('recent');
    const [optionsOpen, setOptionsOpen] = useState(false);
    const isActive = isInteractive && !optionsOpen;

    const signedIn = useSignedInKey();
    const { naming, matching, isReading, failed, partial } = useMineProgress();
    const entries = useMineEntries();
    const { query, setQuery } = useLibrarySessionQuery(SESSION_KEY);
    const committedQuery = useCommittedQuery(query);
    const liked = useLikedShelf(account, entries, playback);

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
            // 手机：返回键退回资料库的目录。
            else if (phone && onBack && document.activeElement !== filterRef.current) onBack();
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
                {phone && onBack && (
                    <button type="button" onClick={onBack} aria-label={t('libraryList.phoneLibrary')} data-list-back className="phone-pressable -ml-2 mb-1 grid h-10 w-10 shrink-0 place-items-center rounded-full">
                        <ChevronLeft size={26} />
                    </button>
                )}
                <div className="min-w-0 flex-1">
                    <h1 className="truncate text-[26px] font-bold leading-tight" data-list-title>{t(phone ? 'libraryList.phoneSongs' : 'libraryList.myMusic')}</h1>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] opacity-55" data-list-mine-status>
                        {(isReading || naming || matching) && <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden />}
                        <span className="truncate">{status}</span>
                    </p>
                </div>
                {!phone && <ListButton
                    name="toggle-shelf"
                    icon={<ChevronDown size={17} className={`transition-transform ${shelfOpen ? 'rotate-180' : ''}`} />}
                    title={t(shelfOpen ? 'libraryList.hideLiked' : 'libraryList.showLiked')}
                    pressed={shelfOpen}
                    onClick={() => setShelfOpen(open => !open)}
                />}
                {!phone && <ListButton name="refresh-mine" icon={<RefreshCw size={15} className={isReading ? 'animate-spin' : ''} />} title={t('options.refresh')} disabled={isReading} onClick={() => void refreshUnifiedLibrary(true)} />}
                {!phone && <ListButton name="mine-options" iconOnlyOnPhone icon={<SlidersHorizontal size={16} />} onClick={() => setOptionsOpen(true)}>{t('libraryList.optionsButton')}</ListButton>}
            </header>
            {shelfOpen && !phone && (
                <ListLikedShelf
                    sources={liked.sources}
                    selected={liked.selected}
                    onSelect={liked.select}
                    items={liked.items}
                    emptyText={liked.emptyText}
                    onPlay={(item, shown) => liked.play(item, shown)}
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
