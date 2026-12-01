import type { SongResult } from '../types';
import { isSameSong, songKeysOf, type SongKeys, type SongNaming } from './sameSong';

// src/utils/unifiedLibrary.ts
// 「我的音乐」总表的规则（纯函数）：各处的歌怎么并成一行、一行放哪一处的、歌名按哪一处的写法显示。
// 不认识任何平台：哪一处的音质高、哪一处用国区写法、某首歌别的写法，都由调用方给。

/** 一处的一首歌。`source` 是来源（平台 id、local、navidrome），`key` 是这首歌的身份。 */
export type LibraryVersion = { key: string; source: string; song: SongResult };

export type UnifiedRow = {
    /** 这一行的身份：第一处的那首歌的 key。 */
    id: string;
    versions: LibraryVersion[];
    /** 在哪些来源的「喜欢」里。 */
    liked: ReadonlySet<string>;
};

/** 一个来源读来的歌，按它自己的先后；`liked` 是其中在「喜欢」里的。 */
export type LibrarySourceSongs = { source: string; versions: readonly LibraryVersion[]; liked: ReadonlySet<string> };

/** 一首歌另外知道的写法（外区歌的国区名）和录音代码。 */
export type SongKnowledge = { namings?: readonly SongNaming[]; isrc?: string };

export const ownNaming = (song: SongResult): SongNaming => ({
    title: song.name,
    artists: song.artists.map(artist => artist.name),
    ...(song.album.name ? { album: song.album.name } : {}),
});

const signature = (known: SongKnowledge | undefined): string => JSON.stringify([known?.namings ?? [], known?.isrc ?? '']);
const keptKeys = new WeakMap<SongResult, { signature: string; keys: SongKeys }>();

/** 一处的比对键。总表每次重算都要，同一首歌只算一次。 */
export const versionKeys = (version: LibraryVersion, known: SongKnowledge | undefined): SongKeys => {
    const now = signature(known);
    const kept = keptKeys.get(version.song);
    if (kept?.signature === now) return kept.keys;
    const keys = songKeysOf({
        namings: [ownNaming(version.song), ...(known?.namings ?? [])],
        durationMs: version.song.durationMs || 0,
        ...(known?.isrc ? { isrc: known.isrc } : {}),
    });
    keptKeys.set(version.song, { signature: now, keys });
    return keys;
};

/** 同一个来源里的两条只有时长几乎一样才并：平台自己给的重复条目（单曲和专辑里的同一首）。 */
const SAME_SOURCE_DURATION_MS = 1000;

/**
 * 把各来源的歌并成总表：按名次轮流取（每家最近加的都在前面），同一首并成一行。
 * `extra` 是联网找到的、不在库里的另一处（key → 那首歌的别处版本），跟着那一行走。
 */
export const mergeLibrary = (
    sources: readonly LibrarySourceSongs[],
    knowledgeOf: (version: LibraryVersion) => SongKnowledge | undefined,
    extra: (version: LibraryVersion) => readonly LibraryVersion[] = () => [],
): UnifiedRow[] => {
    type Draft = { row: { id: string; versions: LibraryVersion[]; liked: Set<string> }; keys: SongKeys[] };
    const drafts: Draft[] = [];
    const byVersion = new Map<string, Draft>();
    const byTitle = new Map<string, Draft[]>();
    const byIsrc = new Map<string, Draft[]>();

    const add = (draft: Draft, version: LibraryVersion, keys: SongKeys) => {
        draft.row.versions.push(version);
        draft.keys.push(keys);
        byVersion.set(version.key, draft);
        keys.titles.forEach(title => {
            const list = byTitle.get(title);
            if (!list) byTitle.set(title, [draft]);
            else if (!list.includes(draft)) list.push(draft);
        });
        if (keys.isrc) byIsrc.set(keys.isrc, [...(byIsrc.get(keys.isrc) ?? []), draft]);
    };
    const matches = (draft: Draft, version: LibraryVersion, keys: SongKeys) => {
        const same = draft.keys.some(other => isSameSong(other, keys));
        if (!same) return false;
        return draft.row.versions.every((other, index) => (
            other.source !== version.source
            || Math.abs(draft.keys[index].durationMs - keys.durationMs) <= SAME_SOURCE_DURATION_MS
        ));
    };
    const place = (version: LibraryVersion): Draft => {
        const keys = versionKeys(version, knowledgeOf(version));
        const candidates = new Set([
            ...(keys.isrc ? byIsrc.get(keys.isrc) ?? [] : []),
            ...[...keys.titles].flatMap(title => byTitle.get(title) ?? []),
        ]);
        let target = [...candidates].find(draft => matches(draft, version, keys));
        if (!target) {
            target = { row: { id: version.key, versions: [], liked: new Set() }, keys: [] };
            drafts.push(target);
        }
        add(target, version, keys);
        return target;
    };

    const longest = Math.max(0, ...sources.map(source => source.versions.length));
    for (let rank = 0; rank < longest; rank += 1) {
        for (const source of sources) {
            const version = source.versions.at(rank);
            if (!version) continue;
            const draft = byVersion.get(version.key) ?? place(version);
            if (source.liked.has(version.key)) draft.row.liked.add(source.source);
            for (const found of extra(version)) {
                // 联网已经认定是同一首：不再按写法比，直接归到这一行（它自己在库里时，归到哪行算哪行）。
                if (!byVersion.has(found.key)) add(draft, found, versionKeys(found, knowledgeOf(found)));
            }
        }
    }
    return drafts.map(draft => draft.row);
};

export type VersionPreference = {
    /** quality：音质高的优先，一样高再看顺序；order：只看顺序。 */
    mode: 'quality' | 'order';
    /** 来源的先后；没列进来的排在后面。 */
    order: readonly string[];
};

/** 放不了的（下架、平台没开）给负数。 */
export type VersionTier = (version: LibraryVersion) => number;

/** 一行的各处，按该放哪一处排好：第一个就是要放的，后面的是它放不了时的替补。 */
export const rankVersions = (
    versions: readonly LibraryVersion[],
    preference: VersionPreference,
    tierOf: VersionTier,
): LibraryVersion[] => {
    const place = (version: LibraryVersion) => {
        const index = preference.order.indexOf(version.source);
        return index < 0 ? preference.order.length : index;
    };
    const ranked = versions.map((version, index) => ({ version, index, tier: tierOf(version) }));
    ranked.sort((left, right) => {
        if ((left.tier < 0) !== (right.tier < 0)) return left.tier < 0 ? 1 : -1;
        const byOrder = place(left.version) - place(right.version);
        const byTier = right.tier - left.tier;
        return (preference.mode === 'quality' ? byTier || byOrder : byOrder || byTier) || left.index - right.index;
    });
    return ranked.map(entry => entry.version);
};

/** 把一份存着的来源顺序补全：新来的来源接在后面，不在了的留着（它回来时还在原位）。 */
export const completeOrder = (stored: readonly string[], known: readonly string[]): string[] => (
    [...new Set([...stored, ...known])]
);

/** 把界面上排好的那几项放回整份顺序里：它们占的还是原来那些位置，没显示的不动。 */
export const placeInOrder = (order: readonly string[], arranged: readonly string[]): string[] => {
    const rest = [...arranged];
    const placed = order.map(entry => (arranged.includes(entry) ? rest.shift() ?? entry : entry));
    return [...placed, ...rest];
};

/** 换上一种写法的歌：只换歌名、歌手名、专辑名，歌还是那首歌。歌手数目对得上时保留各自的链接。 */
export const withNaming = <T extends SongResult>(song: T, naming: SongNaming | undefined): T => {
    if (!naming?.title) return song;
    const artists = naming.artists.filter(Boolean);
    const sameTitle = naming.title === song.name;
    const sameArtists = artists.length === 0 || artists.join('\n') === song.artists.map(artist => artist.name).join('\n');
    const album = naming.album || song.album.name;
    if (sameTitle && sameArtists && album === song.album.name) return song;
    return {
        ...song,
        name: naming.title,
        ...(album === song.album.name ? {} : { album: { ...song.album, name: album } }),
        ...(sameArtists ? {} : {
            artists: artists.length === song.artists.length
                ? song.artists.map((artist, index) => ({ ...artist, name: artists[index] }))
                : artists.map(name => ({ id: '', name })),
        }),
    };
};

/**
 * 一行按国区叫法怎么写：有国区平台的版本就用它的写法（按来源顺序的第一个），没有再用查到的国区名，
 * 都没有就照原样（undefined）。
 */
export const domesticNaming = (
    versions: readonly LibraryVersion[],
    isDomestic: (source: string) => boolean,
    lookedUp: (version: LibraryVersion) => SongNaming | undefined,
): SongNaming | undefined => {
    const domestic = versions.find(version => isDomestic(version.source));
    if (domestic) return ownNaming(domestic.song);
    for (const version of versions) {
        const found = lookedUp(version);
        if (found) return found;
    }
    return undefined;
};

const fold = (text: string) => text.normalize('NFKC').toLowerCase();

/** 筛选：任何一处的歌名、歌手、专辑里有这些字都算，所以用外区名、国区名都搜得到。 */
export const rowMatches = (row: UnifiedRow, query: string, shownName = ''): boolean => {
    const wanted = fold(query.trim());
    if (!wanted) return true;
    return fold(shownName).includes(wanted) || row.versions.some(({ song }) => (
        fold(song.name).includes(wanted)
        || fold(song.album.name).includes(wanted)
        || song.artists.some(artist => fold(artist.name).includes(wanted))
    ));
};
