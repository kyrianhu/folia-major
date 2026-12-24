import type { LocalSong, SongResult, UnifiedSong } from '../../types';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import { useHiddenLibraryPlatformsStore } from '../../stores/useHiddenLibraryPlatformsStore';
import { useOnlineProviderAccountStore, type OnlineProviderAccountState } from '../../stores/useOnlineProviderAccountStore';
import { useUnifiedLibrarySettingsStore, type UnifiedScope } from '../../stores/useUnifiedLibrarySettingsStore';
import { useUnifiedLibraryStore, type UnifiedSourceState } from '../../stores/useUnifiedLibraryStore';
import { toSimplifiedChinese } from '../../utils/chineseText';
import { isSameSong, searchTitleOf, type SongNaming } from '../../utils/sameSong';
import {
    completeOrder, domesticNaming, mergeLibrary, ownNaming, rankVersions, versionKeys, withNaming,
    type LibraryVersion, type SongKnowledge, type UnifiedRow,
} from '../../utils/unifiedLibrary';
import { normalizePlaybackSongSource } from '../../utils/appPlaybackGuards';
import { getFromCache, saveToCache } from '../db';
import { participants } from '../onlineMusic/crossSource';
import { omni } from '../onlineMusic/omni';
import { isSongUnavailable } from '../onlineMusic/songAvailability';
import { getNavidromeConfig } from '../navidromeService';
import { setKnownVersions } from '../onlineMusic/knownVersions';
import type { LocalLibraryDisplayCatalog } from '../playbackAdapters';
import { collectionsToRead, readLocalSource, readNavidromeSource, readOnlineSource, toVersion, type SourceRead } from './readSources';
import { TIER_LOSSLESS, versionTier, type TierContext } from './versionTier';

// src/services/unifiedLibrary/unifiedLibrary.ts
// 「我的音乐」总表：读各来源、查国区叫法、去别的平台找同一首，结果写进 useUnifiedLibraryStore。
// 联网的两件事只在用的人打开之后才做，慢慢地做（不给平台添压力），做过的存下来，下次接着。
// 只读：不往任何平台写东西。

/** 读过不久就不重读；手动刷新不看它。 */
const FRESH_MS = 10 * 60_000;
/** 国区接口一次问这么多首。 */
const NAMES_PER_CALL = 100;
/** 查过没有的，过这么久再查一次。 */
const MISS_KEPT_MS = 30 * 24 * 60 * 60_000;
/** 去别的平台找，两次搜索之间隔这么久；一个平台连着这么多次没答就歇到下次。 */
export const MATCH_GAP_MS = 2500;
const MATCH_FAILURES = 3;
const MATCH_LIMIT = 10;
/** 找到多少首存一次盘。 */
const SAVE_EVERY = 10;

// 键的开头让它们归进「歌单」这一类缓存：清歌单缓存时一起清，重读就有。
const sourceCacheKey = (source: string, accountId: string) => `playlist_tracks_unified_${source}_${accountId}`;
const NAMES_CACHE_KEY = 'playlist_detail_unified_names_cn';
const FOUND_CACHE_KEY = 'playlist_detail_unified_found';

type StoredNames = Record<string, { naming: SongNaming | null; at: number }>;
type StoredFound = Record<string, { songs: SongResult[]; at: number }>;

let storedNames: StoredNames = {};
let storedFound: StoredFound = {};
let loadedStored: Promise<void> | null = null;

/** 先前查到、找到的，用之前从盘上读一次。 */
const loadStored = (): Promise<void> => {
    loadedStored ??= (async () => {
        const [names, found] = await Promise.all([
            getFromCache<StoredNames>(NAMES_CACHE_KEY),
            getFromCache<StoredFound>(FOUND_CACHE_KEY),
        ]);
        const now = Date.now();
        storedNames = Object.fromEntries(Object.entries(names ?? {}).filter(([, entry]) => entry.naming || now - entry.at < MISS_KEPT_MS));
        storedFound = Object.fromEntries(Object.entries(found ?? {}).filter(([, entry]) => entry.songs.length > 0 || now - entry.at < MISS_KEPT_MS));
        const store = useUnifiedLibraryStore.getState();
        store.addNames(Object.fromEntries(Object.entries(storedNames).map(([key, entry]) => [key, entry.naming])));
        store.addFound(Object.fromEntries(Object.entries(storedFound).map(([key, entry]) => [key, versionsOfSongs(entry.songs)])));
    })().catch((error: unknown) => {
        console.warn('[UnifiedLibrary] stored matches could not be read', error);
    });
    return loadedStored;
};

const versionsOfSongs = (songs: readonly SongResult[]): LibraryVersion[] => (
    songs.map(toVersion).filter((version): version is LibraryVersion => version !== null)
);

const accountOf = (source: string): OnlineProviderAccountState | undefined => useOnlineProviderAccountStore.getState().accounts[source];
const isSignedIn = (source: string): boolean => accountOf(source)?.status === 'authenticated' && omni.isProviderShown(source);
const isPlatformVisibleInLibrary = (source: string): boolean => (
    isSignedIn(source) && !useHiddenLibraryPlatformsStore.getState().isPlatformHidden(source)
);

/** 由资料库层注入的「该平台被手动隐藏的歌单 id」读取器，避免服务层反向依赖 library 目录。 */
let readHiddenCollectionIdsForSource: ((source: string) => ReadonlySet<string>) | null = null;

export const setHiddenCollectionIdsReader = (reader: ((source: string) => ReadonlySet<string>) | null): void => {
    readHiddenCollectionIdsForSource = reader;
};

const visibleCollectionsOf = (source: string, collections: readonly NonNullable<OnlineProviderAccountState['collections']>[number][]) => {
    const hidden = readHiddenCollectionIdsForSource?.(source);
    if (!hidden || hidden.size === 0) return collections;
    return collections.filter(collection => !hidden.has(String(collection.id)));
};

/** 总表现在能收的来源，默认的先后：本地、自己的服务器、各平台（排除在资料库中隐藏的平台）。 */
export const readySources = (): string[] => [
    'local',
    ...(getNavidromeConfig() ? ['navidrome'] : []),
    ...omni.getProviderSummaries().map(provider => provider.providerId).filter(isPlatformVisibleInLibrary),
];

/** 生效的先后：存着的，加上没排过的。 */
export const effectiveOrder = (): string[] => completeOrder(useUnifiedLibrarySettingsStore.getState().order, readySources());

type Library = { songs: readonly LocalSong[]; catalog: LocalLibraryDisplayCatalog | undefined };
let localLibrary: Library = { songs: [], catalog: undefined };
let localById = new Map<string, LocalSong>();

/** 本地曲库由界面交进来（它在那里是现成的）；没变就不重建。 */
export const setUnifiedLocalLibrary = (library: Library): void => {
    if (library.songs === localLibrary.songs && library.catalog === localLibrary.catalog) return;
    localLibrary = library;
    localById = new Map(library.songs.map(song => [song.id, song]));
    useUnifiedLibraryStore.getState().setSource('local', { ...readLocalSource(library.songs, library.catalog), status: 'ready', readAt: Date.now(), stamp: '' });
};

export const tierContext = (): TierContext => ({
    quality: useAudioSettingsStore.getState().audioQuality,
    localSong: id => localById.get(id),
    isReady: isSignedIn,
});

/** 一行该放哪一处：第一个就是，后面的是替补。 */
export const rankRow = (versions: readonly LibraryVersion[], context = tierContext()): LibraryVersion[] => (
    rankVersions(versions, { mode: useUnifiedLibrarySettingsStore.getState().prefer, order: effectiveOrder() }, version => versionTier(version, context))
);

export const isDomesticSource = (source: string): boolean => omni.getNameRegion(source) === 'cn';

/** 一首歌另外知道的：查到的国区写法、录音代码。 */
export const knowledgeOf = (version: LibraryVersion): SongKnowledge | undefined => {
    const naming = useUnifiedLibraryStore.getState().names[version.key];
    const ref = version.song.sourceRef;
    const isrc = ref?.kind === 'online' ? ref.providerData?.isrc : undefined;
    if (!naming && typeof isrc !== 'string') return undefined;
    return { ...(naming ? { namings: [naming] } : {}), ...(typeof isrc === 'string' ? { isrc } : {}) };
};

type RowsInput = Pick<ReturnType<typeof useUnifiedLibraryStore.getState>, 'sources' | 'names' | 'found'> & { order: string };
let rowsInput: RowsInput | null = null;
let rows: UnifiedRow[] = [];
let rowByKey = new Map<string, UnifiedRow>();

/** 此刻的总表。没有东西变就是同一份。 */
export const unifiedRows = (): readonly UnifiedRow[] => {
    const { sources, names, found } = useUnifiedLibraryStore.getState();
    // 退出登录、关掉的来源立刻不在表里，不等下一次刷新。
    const ready = new Set(readySources());
    const order = effectiveOrder().filter(source => ready.has(source));
    const input: RowsInput = { sources, names, found, order: order.join(' ') };
    const same = rowsInput
        && rowsInput.sources === sources && rowsInput.names === names && rowsInput.found === found && rowsInput.order === input.order;
    if (same) return rows;
    rowsInput = input;
    rows = mergeLibrary(
        order.filter(source => source in sources).map(source => ({ source, versions: sources[source].versions, liked: sources[source].liked })),
        knowledgeOf,
        version => found[version.key] ?? [],
    );
    rowByKey = new Map(rows.flatMap(row => row.versions.map(version => [version.key, row] as const)));
    return rows;
};

/** 这首歌在总表的哪一行。 */
export const unifiedRowOf = (song: SongResult): UnifiedRow | undefined => {
    const version = toVersion(song);
    unifiedRows();
    return version ? rowByKey.get(version.key) : undefined;
};

/** 一行的歌名怎么写：开着「国区叫法」时按国区的，否则就是放的那一处自己的。 */
export const rowNaming = (versions: readonly LibraryVersion[], order = effectiveOrder()): SongNaming | undefined => {
    if (!useUnifiedLibrarySettingsStore.getState().domesticNames) return undefined;
    const place = (version: LibraryVersion) => (order.includes(version.source) ? order.indexOf(version.source) : order.length);
    const sorted = [...versions].sort((left, right) => place(left) - place(right));
    const names = useUnifiedLibraryStore.getState().names;
    return domesticNaming(sorted, isDomesticSource, version => names[version.key] ?? undefined);
};

/** 一行拿去放、拿去显示的那首歌：选好的那一处，名字按选项写。 */
export const rowSong = (row: UnifiedRow, ranked = rankRow(row.versions)): SongResult => (
    withNaming(ranked[0].song, rowNaming(row.versions))
);

/** 别处（平台自己的歌单、专辑页）的一首歌按国区叫法怎么写；没查过、没有的照原样。 */
export const domesticSong = <T extends SongResult>(song: T, names: Readonly<Record<string, SongNaming | null>>): T => {
    const version = toVersion(song);
    return withNaming(song, version ? names[version.key] ?? undefined : undefined);
};

/** 这个平台此刻要读的是谁的、哪几张歌单。第一段是账号。 */
const onlineStamp = (source: string, scope: UnifiedScope): string => {
    const account = accountOf(source);
    if (account?.status !== 'authenticated') return 'nobody';
    const visible = visibleCollectionsOf(source, account.collections);
    const { liked, others } = collectionsToRead(visible, scope);
    const ids = [liked, ...others].map(collection => String(collection?.id ?? '')).join(',');
    return `${encodeURIComponent(String(account.user?.id ?? ''))} ${scope} ${ids}`;
};

const reading = new Map<string, Promise<void>>();
let generation = 0;

type SourceTask = {
    source: string;
    /** 缓存按账号分；null 不缓存（Navidrome 读得快，地址里还带着凭据）。 */
    accountId: string | null;
    stamp: () => string;
    read: (stillWanted: () => boolean) => Promise<SourceRead>;
};

const readSource = ({ source, accountId, stamp, read }: SourceTask): Promise<void> => {
    const startedIn = generation;
    const startedFor = stamp();
    const readingKey = `${source} ${startedFor}`;
    const running = reading.get(readingKey);
    if (running) return running;
    // 换了一轮（强制刷新），或者换了账号、歌单：读回来的不要了。
    const stillWanted = () => startedIn === generation && stamp() === startedFor;
    const store = useUnifiedLibraryStore.getState;
    const work = (async () => {
        const key = accountId === null ? null : sourceCacheKey(source, accountId);
        // 别的账号留下的不当作这个账号的。
        const mine = () => {
            const state = store().sources[source] as UnifiedSourceState | undefined;
            return state?.stamp.split(' ')[0] === startedFor.split(' ')[0] ? state : undefined;
        };
        if (key && !mine()) {
            const kept = await getFromCache<{ songs: SongResult[]; liked: string[] }>(key);
            if (kept && stillWanted()) {
                store().setSource(source, { status: 'loading', versions: versionsOfSongs(kept.songs), liked: new Set(kept.liked), readAt: 0, stamp: startedFor });
            }
        }
        if (!stillWanted()) return;
        const before = mine();
        store().setSource(source, { versions: before?.versions ?? [], liked: before?.liked ?? new Set(), readAt: before?.readAt ?? 0, status: 'loading', stamp: startedFor });
        try {
            const result = await read(stillWanted);
            if (!stillWanted()) return;
            if (result.incomplete) {
                // 没读全：读到的换上，没读到的先留着上一次的；不存，下次进来再读。
                const before = mine();
                const read = new Set(result.versions.map(version => version.key));
                store().setSource(source, {
                    versions: [...result.versions, ...(before?.versions ?? []).filter(version => !read.has(version.key))],
                    liked: new Set([...result.liked, ...(before?.liked ?? [])]),
                    status: 'error', readAt: before?.readAt ?? 0, stamp: startedFor,
                });
                return;
            }
            store().setSource(source, { versions: result.versions, liked: result.liked, status: 'ready', readAt: Date.now(), stamp: startedFor });
            if (key) void saveToCache(key, { songs: result.versions.map(version => version.song), liked: [...result.liked] });
        } catch (error) {
            console.warn('[UnifiedLibrary] a source could not be read', source, error);
            // 读失败不清已经有的：平台一时不通，总表里它的歌还在。
            const kept = mine();
            if (kept && stillWanted()) store().setSource(source, { ...kept, status: 'error' });
        }
    })().finally(() => { if (reading.get(readingKey) === work) reading.delete(readingKey); });
    reading.set(readingKey, work);
    return work;
};

/** 把各来源读进总表。`force` 时不看新不新；换了收歌的范围也要 force。 */
export const refreshUnifiedLibrary = async (force = false): Promise<void> => {
    if (force) {
        generation += 1;
        reading.clear();
    }
    await loadStored();
    const { scope } = useUnifiedLibrarySettingsStore.getState();
    const ready = readySources();
    useUnifiedLibraryStore.getState().dropSources(new Set(ready));
    const store = useUnifiedLibraryStore.getState();
    const now = Date.now();
    const tasks: SourceTask[] = ready.filter(source => source !== 'local').flatMap((source): SourceTask[] => {
        if (source === 'navidrome') {
            return [{ source, accountId: null, stamp: () => scope, read: (stillWanted: () => boolean) => readNavidromeSource(scope, stillWanted) }];
        }
        const account = accountOf(source);
        // 账号的歌单还没读回来：等它回来（界面会再叫一次），不能先记成一首都没有。
        if (!account || account.collections.length === 0) return [];
        return [{
            source,
            accountId: String(account.user?.id ?? ''),
            stamp: () => onlineStamp(source, scope),
            read: (stillWanted: () => boolean) => readOnlineSource(visibleCollectionsOf(source, account.collections), scope, stillWanted),
        }];
    });
    await Promise.all(tasks.map(task => {
        const known = store.sources[task.source] as UnifiedSourceState | undefined;
        const isFresh = known?.status === 'ready' && known.stamp === task.stamp() && now - known.readAt < FRESH_MS;
        return isFresh && !force ? Promise.resolve() : readSource(task);
    }));
    startUnifiedTasks();
};

// —— 查国区叫法 ——

let namingRun: Promise<void> | null = null;

const simplified = (naming: SongNaming & { traditional?: boolean }): SongNaming => {
    const write = naming.traditional ? toSimplifiedChinese : (text: string) => text;
    return {
        title: write(naming.title),
        artists: naming.artists.map(write),
        ...(naming.album ? { album: write(naming.album) } : {}),
    };
};

const wantsNames = (): boolean => {
    const { domesticNames, matchOnline } = useUnifiedLibrarySettingsStore.getState();
    return domesticNames || matchOnline;
};

/** 把这些歌的国区叫法查回来（查过的不再查）。`songs` 可以来自任何页面。 */
const lookUpNames = async (versions: readonly LibraryVersion[]): Promise<void> => {
    await loadStored();
    const store = useUnifiedLibraryStore.getState;
    const missing = versions.filter(version => !(version.key in store().names) && omni.canNameSongsIn(version.source));
    const total = missing.length;
    if (total === 0) return;
    try {
        for (let start = 0; start < total && wantsNames(); start += NAMES_PER_CALL) {
            store().setTask('naming', { done: start, total });
            const batch = missing.slice(start, start + NAMES_PER_CALL);
            const bySource = new Map<string, LibraryVersion[]>();
            batch.forEach(version => bySource.set(version.source, [...(bySource.get(version.source) ?? []), version]));
            for (const [source, group] of bySource) {
                const answer = await omni.getSongNamesIn(source, group.map(version => version.song as UnifiedSong), 'cn');
                const at = Date.now();
                const found: Record<string, SongNaming | null> = {};
                group.forEach((version, index) => {
                    const naming = answer[index] ? simplified(answer[index]) : null;
                    found[version.key] = naming;
                    storedNames[version.key] = { naming, at };
                });
                store().addNames(found);
            }
            void saveToCache(NAMES_CACHE_KEY, storedNames);
        }
    } catch (error) {
        // 查不动（断网、被限）：这一轮到此为止，没查的下次再查。
        console.warn('[UnifiedLibrary] the region\'s names could not be looked up', error);
    } finally {
        store().setTask('naming', null);
    }
};

const runNaming = (): Promise<void> => {
    namingRun ??= lookUpNames(
        Object.values(useUnifiedLibraryStore.getState().sources).flatMap(source => [...source.versions]),
    ).finally(() => { namingRun = null; });
    return namingRun;
};

/** 别的页面打开的歌单要按国区叫法显示：排在总表后面查。 */
export const requestDomesticNames = (songs: readonly SongResult[]): void => {
    if (!useUnifiedLibrarySettingsStore.getState().domesticNames) return;
    const versions = versionsOfSongs(songs);
    const known = useUnifiedLibraryStore.getState().names;
    if (!versions.some(version => !(version.key in known) && omni.canNameSongsIn(version.source))) return;
    namingRun = (namingRun ?? Promise.resolve()).then(() => lookUpNames(versions)).finally(() => { namingRun = null; });
};

// —— 去别的平台找同一首 ——

let matchingRun: Promise<void> | null = null;
const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

type MatchDeps = {
    search: (source: string, query: string) => Promise<readonly SongResult[]>;
    wait: (ms: number) => Promise<void>;
};
const matchDeps: MatchDeps = {
    search: async (source, query) => (await omni.searchProviderSongs(source, query, { limit: MATCH_LIMIT, offset: 0 })).items,
    wait,
};

/** 能拿来补更好音质的平台：登录着、能搜、这个账号设的音质下放得出无损、由应用自己放。 */
const matchTargets = (): string[] => {
    const { quality } = tierContext();
    const searchable = new Set(participants('search').ready);
    return effectiveOrder().filter(source => {
        if (source === 'local' || source === 'navidrome' || !searchable.has(source) || !isSignedIn(source)) return false;
        const level = omni.resolveAudioQuality(source, quality);
        return (level === 'lossless' || level === 'hires') && omni.getProviderCapabilities(source).playback;
    });
};

/** 还值得去找的行：没有一处放得出无损，也没找过。 */
export const rowsToMatch = (rows: readonly UnifiedRow[]): UnifiedRow[] => {
    const { found } = useUnifiedLibraryStore.getState();
    const context = tierContext();
    return rows.filter(row => (
        row.versions.every(version => !(version.key in found))
        && row.versions.some(version => version.song.durationMs > 0)
        && row.versions.every(version => versionTier(version, context) < TIER_LOSSLESS)
    ));
};

/** 一个平台的搜索结果里，和这一行是同一首的那条。时长必须两边都知道：搜来的东西要认得更严。 */
export const pickSameSong = (row: UnifiedRow, results: readonly SongResult[]): LibraryVersion | null => {
    const keys = row.versions.map(version => versionKeys(version, knowledgeOf(version)));
    for (const version of versionsOfSongs(results)) {
        if (!(version.song.durationMs > 0) || isSongUnavailable(version.song)) continue;
        const candidate = versionKeys(version, undefined);
        if (keys.some(own => own.durationMs > 0 && isSameSong(own, candidate))) return version;
    }
    return null;
};

const matchRow = async (row: UnifiedRow, targets: readonly string[], failures: Map<string, number>, deps: MatchDeps): Promise<LibraryVersion[] | null> => {
    const naming = domesticNaming(row.versions, isDomesticSource, version => useUnifiedLibraryStore.getState().names[version.key] ?? undefined)
        ?? ownNaming(row.versions[0].song);
    const query = `${searchTitleOf(naming.title)} ${naming.artists[0] ?? ''}`.trim();
    let asked = 0;
    for (const target of targets) {
        if ((failures.get(target) ?? 0) >= MATCH_FAILURES || row.versions.some(version => version.source === target)) continue;
        await deps.wait(MATCH_GAP_MS);
        try {
            const results = await deps.search(target, query);
            failures.set(target, 0);
            asked += 1;
            const same = pickSameSong(row, results);
            if (same) return [same];
        } catch (error) {
            failures.set(target, (failures.get(target) ?? 0) + 1);
            console.warn('[UnifiedLibrary] a platform could not be searched', target, error instanceof Error ? error.message : 'unknown');
        }
    }
    // 一个平台都没答上来：不记成「没有」，下次再找。
    return asked > 0 ? [] : null;
};

/** 慢慢地把只有有损的歌去别的平台找一遍。关掉开关、退出登录就停；找到的存下来。 */
export const matchOnline = async (rows: readonly UnifiedRow[], deps: MatchDeps = matchDeps): Promise<void> => {
    const store = useUnifiedLibraryStore.getState;
    const todo = rowsToMatch(rows);
    const failures = new Map<string, number>();
    let unsaved = 0;
    const save = () => {
        unsaved = 0;
        void saveToCache(FOUND_CACHE_KEY, storedFound);
    };
    try {
        for (const [index, row] of todo.entries()) {
            if (!useUnifiedLibrarySettingsStore.getState().matchOnline) break;
            const targets = matchTargets().filter(target => (failures.get(target) ?? 0) < MATCH_FAILURES);
            if (targets.length === 0) break;
            store().setTask('matching', { done: index, total: todo.length });
            const found = await matchRow(row, targets, failures, deps);
            if (!found) continue;
            const at = Date.now();
            const { key } = row.versions[0];
            storedFound[key] = { songs: found.map(version => version.song), at };
            store().addFound({ [key]: found });
            unsaved += 1;
            if (unsaved >= SAVE_EVERY) save();
        }
    } finally {
        if (unsaved > 0) save();
        store().setTask('matching', null);
    }
};

/** 该做的联网的事接着做：先查国区叫法（认同一首要靠它），再去别的平台找。已经在做就不重复。 */
export const startUnifiedTasks = (): void => {
    if (!wantsNames()) return;
    matchingRun ??= (async () => {
        await runNaming();
        if (useUnifiedLibrarySettingsStore.getState().matchOnline && matchTargets().length > 0) await matchOnline(unifiedRows());
    })().catch((error: unknown) => {
        console.warn('[UnifiedLibrary] matching stopped', error);
    }).finally(() => { matchingRun = null; });
};

// 放不了时换一处：先换总表里已经认定的同一首，再去联网找（sameSongElsewhere）。
setKnownVersions(song => {
    const version = toVersion(song);
    const row = unifiedRowOf(song);
    if (!version || !row) return [];
    const context = tierContext();
    const naming = rowNaming(row.versions);
    return rankRow(row.versions, context)
        .filter(entry => entry.key !== version.key && versionTier(entry, context) >= 0)
        .map(entry => normalizePlaybackSongSource(withNaming(entry.song, naming)));
});
