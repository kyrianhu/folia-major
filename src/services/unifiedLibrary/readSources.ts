import type { LocalSong, SongResult } from '../../types';
import type { ProviderCollection } from '../../types/onlineMusic';
import type { UnifiedScope } from '../../stores/useUnifiedLibrarySettingsStore';
import type { LibraryVersion } from '../../utils/unifiedLibrary';
import { getPlaybackSourceRef } from '../../utils/appPlaybackGuards';
import { LIST_ROW_COVER_SIZE, buildLocalQueue, buildUnifiedNavidromeSong, type LocalLibraryDisplayCatalog } from '../playbackAdapters';
import { getNavidromeConfig, navidromeApi } from '../navidromeService';
import { omni } from '../onlineMusic/omni';

// src/services/unifiedLibrary/readSources.ts
// 各来源收哪些歌、怎么整个读出来。在线平台：「喜欢的歌」那张歌单，加上平台给的整个资料库（有的平台收歌不靠点喜欢）；
// 两样都没有的用它第一张自己的歌单。选了「加上我建的歌单」再读那些。只读，什么都不改。

const PAGE_SIZE = 100;
// 一张歌单不会有这么多页；音源的 hasMore 一直为真时不让它读个没完。
const MAX_PAGES = 200;

export type SourceRead = {
    versions: LibraryVersion[];
    liked: Set<string>;
    /** 有歌单没读出来（或没读完）：读到的照收，没读到的先用上一次的。 */
    incomplete?: boolean;
};

/** 一首歌在总表里的身份；歌以外的条目（播客、视频）不收。 */
export const toVersion = (song: SongResult): LibraryVersion | null => {
    const ref = getPlaybackSourceRef(song);
    if (ref.kind === 'stage' || song.itemKind) return null;
    const source = ref.kind === 'online' ? ref.providerId : ref.kind;
    return { key: `${source}:${ref.mediaId}`, source, song };
};

const versionsOf = (songs: readonly SongResult[]): LibraryVersion[] => {
    const seen = new Set<string>();
    return songs.flatMap(song => {
        const version = toVersion(song);
        if (!version || seen.has(version.key)) return [];
        seen.add(version.key);
        return [version];
    });
};

type CollectionRead = { songs: SongResult[]; error?: unknown };

/** 读到一半不通：读到的留着。 */
const readCollection = async (collection: ProviderCollection, stillWanted: () => boolean): Promise<CollectionRead> => {
    const songs: SongResult[] = [];
    let offset = 0;
    for (let page = 0; page < MAX_PAGES && stillWanted(); page += 1) {
        try {
            const answer = await omni.getCollectionTracks(collection, { limit: PAGE_SIZE, offset });
            songs.push(...answer.items);
            if (!answer.hasMore) break;
            // 说还有却没往前走：没读全也收下，总表下次刷新再补。
            if (answer.nextOffset <= offset) break;
            offset = answer.nextOffset;
        } catch (error) {
            console.warn('[UnifiedLibrary] a list could not be read', { offset }, error);
            return { songs, error };
        }
    }
    return { songs };
};

/** 这个平台的账号里，总表要读的几张歌单；`liked` 是「喜欢」。 */
export const collectionsToRead = (collections: readonly ProviderCollection[], scope: UnifiedScope): { liked: ProviderCollection | null; others: ProviderCollection[] } => {
    const playlists = collections.filter(collection => collection.type === 'playlist');
    const owned = playlists.filter(collection => collection.isOwned === true && collection.isLiked !== true);
    const whole = playlists.filter(collection => collection.isWholeLibrary === true);
    const liked = playlists.find(collection => collection.isLiked === true) ?? null;
    if (scope === 'owned') return { liked, others: [...whole, ...owned.filter(collection => collection.isWholeLibrary !== true)] };
    if (whole.length > 0) return { liked, others: whole };
    return { liked, others: liked ? [] : owned.slice(0, 1) };
};

export const readOnlineSource = async (
    collections: readonly ProviderCollection[],
    scope: UnifiedScope,
    stillWanted: () => boolean,
): Promise<SourceRead> => {
    const { liked, others } = collectionsToRead(collections, scope);
    const errors: unknown[] = [];
    const songs: SongResult[] = [];
    let likedSongs: SongResult[] = [];
    // 一张歌单读不出来不拖累其余的。
    for (const collection of liked ? [liked, ...others] : others) {
        if (!stillWanted()) break;
        const read = await readCollection(collection, stillWanted);
        if (collection === liked) likedSongs = read.songs;
        songs.push(...read.songs);
        if (read.error !== undefined) errors.push(read.error);
    }
    if (errors.length > 0 && songs.length === 0) throw errors[0];
    const likedVersions = versionsOf(likedSongs);
    return {
        versions: versionsOf(songs),
        liked: new Set(likedVersions.map(version => version.key)),
        ...(errors.length > 0 ? { incomplete: true } : {}),
    };
};

const NAVIDROME_PAGE = 500;

export const readNavidromeSource = async (scope: UnifiedScope, stillWanted: () => boolean): Promise<SourceRead> => {
    const config = getNavidromeConfig();
    if (!config) return { versions: [], liked: new Set() };
    const starred = await navidromeApi.getStarred2(config);
    if (!starred) throw new Error('Navidrome did not answer');
    const all = [...starred];
    // 空的查询词列出全部歌（Navidrome 支持；不支持的服务器答空）。
    for (let offset = 0; scope === 'owned' && stillWanted() && offset < NAVIDROME_PAGE * MAX_PAGES; offset += NAVIDROME_PAGE) {
        const page = (await navidromeApi.search(config, '', 0, 0, NAVIDROME_PAGE, offset))?.song ?? [];
        all.push(...page);
        if (page.length < NAVIDROME_PAGE) break;
    }
    const songs = (list: typeof starred) => versionsOf(list.map(song => buildUnifiedNavidromeSong(navidromeApi.toNavidromeSong(config, song))));
    return { versions: songs(all), liked: new Set(songs(starred).map(version => version.key)) };
};

/** 本地曲库：全部收，新加的在前。 */
export const readLocalSource = (songs: readonly LocalSong[], catalog: LocalLibraryDisplayCatalog | undefined): SourceRead => ({
    versions: versionsOf(buildLocalQueue([...songs].sort((left, right) => right.addedAt - left.addedAt), undefined, catalog, LIST_ROW_COVER_SIZE)),
    liked: new Set(),
});
