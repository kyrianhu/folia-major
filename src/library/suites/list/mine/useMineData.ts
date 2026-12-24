import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SongResult } from '../../../../types';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { useLibraryAccountProviders } from '../../../core/account/useLibraryAccount';
import { openLoginWindow } from '../../../../components/login/loginWindowStore';
import { rowStatus } from '../../../../components/login/platformRows';
import { providerDisplayName } from '../../../../i18n/providerName';
import {
    rankRow, refreshUnifiedLibrary, rowNaming, rowSong, setHiddenCollectionIdsReader, setUnifiedLocalLibrary, tierContext, unifiedRows,
} from '../../../../services/unifiedLibrary/unifiedLibrary';
import { useHiddenCollectionsStore } from '../../../core/collection/useHiddenCollectionsStore';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { useHiddenLibraryPlatformsStore } from '../../../../stores/useHiddenLibraryPlatformsStore';
import { useOnlineProviderAccountStore } from '../../../../stores/useOnlineProviderAccountStore';
import { useUnifiedLibrarySettingsStore } from '../../../../stores/useUnifiedLibrarySettingsStore';
import { useUnifiedLibraryStore, type UnifiedSourceState } from '../../../../stores/useUnifiedLibraryStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { rowMatches, withNaming, type LibraryVersion, type UnifiedRow } from '../../../../utils/unifiedLibrary';
import { ALL_LIKED, type ShelfItem, type ShelfSource } from './shelfModel';
import { useSourceLabel } from './ListVersionMarks';

// src/library/suites/list/mine/useMineData.ts
// 合成一张的总表（各平台、本地、音乐服务器的歌，同一首只占一行）要的数据：每一行算好的歌、读取的进度、「我的喜欢」那一排。
// 「主页」和「我的音乐」都读这里。怎么合、放哪一处、歌名怎么写都在 services/unifiedLibrary。
// 读总表（useUnifiedLibraryDriver）由首页这一层挂着，换到哪一页都在读。

/** 没读到的过这么久再读，最多这么多次；之后等手动刷新。 */
const READ_RETRY_MS = 15_000;
const READ_RETRIES = 3;

/** 一行要显示、要播的东西，算一次。 */
export type MineEntry = { row: UnifiedRow; ranked: LibraryVersion[]; song: SongResult; keys: string[] };

/** 谁登录着、有哪些歌单：变了就要重读总表。 */
export const useSignedInKey = (): string => useOnlineProviderAccountStore(state => (
    Object.entries(state.accounts)
        .filter(([, account]) => account.status === 'authenticated')
        .map(([id, account]) => `${id}:${String(account.user?.id ?? '')}:${account.collections.filter(list => list.isLiked || list.isWholeLibrary).map(list => String(list.id)).join(',')}:${account.collections.length}`)
        .sort()
        .join('|')
));

export const useMineEntries = (): MineEntry[] => {
    // 这几样变了，总表、选哪一处、怎么写就可能变。
    const sources = useUnifiedLibraryStore(state => state.sources);
    const names = useUnifiedLibraryStore(state => state.names);
    const found = useUnifiedLibraryStore(state => state.found);
    const prefer = useUnifiedLibrarySettingsStore(state => state.prefer);
    const order = useUnifiedLibrarySettingsStore(state => state.order);
    const domesticNames = useUnifiedLibrarySettingsStore(state => state.domesticNames);
    const quality = useAudioSettingsStore(state => state.audioQuality);
    const hiddenProviders = useHiddenLibraryPlatformsStore(state => state.hiddenProviders);
    const accounts = useSignedInKey();
    return useMemo(() => {
        const context = tierContext();
        return unifiedRows().map(row => {
            const ranked = rankRow(row.versions, context);
            return { row, ranked, song: rowSong(row, ranked), keys: row.versions.map(version => getPlaybackSongKey(version.song)) };
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 服务从 store 读它们；列在这里是为了它们变了就重算
    }, [sources, names, found, prefer, order, domesticNames, quality, hiddenProviders, accounts]);
};

/** 读总表：本地曲库交给服务，登录变了就重读；平台一时不通（刚启动、刚连上网）过一会自己再读，读成了就停。 */
export const useUnifiedLibraryDriver = ({ localSongs, localLibraryCatalog, navidromeEnabled }: Pick<LibraryHomeSurfaceProps, 'localSongs' | 'localLibraryCatalog' | 'navidromeEnabled'>): void => {
    const signedIn = useSignedInKey();
    const hiddenProviders = useHiddenLibraryPlatformsStore(state => state.hiddenProviders);
    const hiddenByScope = useHiddenCollectionsStore(state => state.hiddenByScope);
    useEffect(() => {
        setHiddenCollectionIdsReader(source => new Set(useHiddenCollectionsStore.getState().hiddenByScope[`online:${source}`] ?? []));
        return () => setHiddenCollectionIdsReader(null);
    }, []);
    useEffect(() => setUnifiedLocalLibrary({ songs: localSongs, catalog: localLibraryCatalog }), [localLibraryCatalog, localSongs]);
    useEffect(() => {
        void refreshUnifiedLibrary();
    }, [signedIn, navidromeEnabled, hiddenProviders, hiddenByScope]);
    const sourceStates = useUnifiedLibraryStore(state => state.sources);
    const isReading = Object.values(sourceStates).some(source => source.status === 'loading');
    const failedStates = Object.entries(sourceStates).filter(([, source]) => source.status === 'error');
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
};

/** 总表读到哪了：在读、在查叫法、在认同曲，哪几家没读到（一首都没有 / 只读到一部分）。 */
export const useMineProgress = () => {
    const labelOf = useSourceLabel();
    const sourceStates = useUnifiedLibraryStore(state => state.sources);
    const naming = useUnifiedLibraryStore(state => state.naming);
    const matching = useUnifiedLibraryStore(state => state.matching);
    const isReading = Object.values(sourceStates).some(source => source.status === 'loading');
    const failedStates = Object.entries(sourceStates).filter(([, source]) => source.status === 'error');
    const failed = failedStates.filter(([, source]) => source.versions.length === 0).map(([id]) => labelOf(id));
    const partial = failedStates.filter(([, source]) => source.versions.length > 0).map(([id]) => labelOf(id));
    return { sourceStates, naming, matching, isReading, failed, partial, labelOf };
};

/** 一个来源读到哪了；还没轮到它读时没有。 */
const stateOf = (states: Readonly<Record<string, UnifiedSourceState>>, id: string): UnifiedSourceState | undefined => states[id];

/** 「我的喜欢」那一排：可选的平台、选着的平台、排里的歌、点一张怎么放。 */
export const useLikedShelf = (account: LibraryHomeSurfaceProps['account'], entries: readonly MineEntry[], playback: LibraryHomeSurfaceProps['playback']) => {
    const { t, i18n } = useTranslation();
    const { sourceStates, isReading, labelOf } = useMineProgress();
    const [shelf, setShelf] = useState(ALL_LIKED);
    const { providers } = useLibraryAccountProviders(account);
    const hiddenProviders = useHiddenLibraryPlatformsStore(state => state.hiddenProviders);
    const sources = useMemo<ShelfSource[]>(() => {
        const extra = ['local', 'navidrome'].filter(id => (stateOf(sourceStates, id)?.versions.length ?? 0) > 0);
        return [
            ...providers
                .filter(provider => !hiddenProviders.includes(provider.providerId))
                .map(provider => {
                    const status = rowStatus(provider);
                    const state = stateOf(sourceStates, provider.providerId);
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
    }, [providers, hiddenProviders, sourceStates, i18n.language]);
    // 选着的平台登出了、没了：回到全部。
    const selected = shelf === ALL_LIKED || sources.some(source => source.id === shelf && !source.signedOut) ? shelf : ALL_LIKED;

    const items = useMemo<ShelfItem[]>(() => {
        const item = (entry: MineEntry, song: SongResult): ShelfItem => ({
            id: entry.row.id, song, keys: entry.keys, matches: wanted => rowMatches(entry.row, wanted, song.name),
        });
        if (selected === ALL_LIKED) {
            // 哪个平台都没有点过喜欢的：整张总表就是。
            const liked = entries.filter(entry => entry.row.liked.size > 0);
            return (liked.length > 0 ? liked : entries).map(entry => item(entry, entry.song));
        }
        // 一个平台：照它自己的先后，没有「喜欢」的（本地、没有这张歌单的平台）就是它的全部。
        const state = stateOf(sourceStates, selected);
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
    }, [entries, selected, sourceStates]);

    const entryById = useMemo(() => new Map(entries.map(entry => [entry.row.id, entry])), [entries]);
    const play = (pressed: ShelfItem | null, shown: readonly ShelfItem[], options?: { shuffle?: boolean }) => {
        const songs = shown.flatMap(entry => entryById.get(entry.id)?.song ?? []);
        if (!pressed) {
            if (songs.length > 0) playback.playAll(songs, options);
            return;
        }
        const song = entryById.get(pressed.id)?.song;
        if (song) playback.playTrack(song, songs);
    };
    const select = (source: string, pressedElement: HTMLElement) => {
        if (sources.find(candidate => candidate.id === source)?.signedOut) openLoginWindow(source, pressedElement);
        else setShelf(source);
    };
    const emptyText = sources.find(source => source.id === selected)?.isLoading || (selected === ALL_LIKED && isReading)
        ? t('playlist.loading')
        : t('libraryList.likedEmpty');
    return { sources, selected, select, items, play, emptyText };
};
