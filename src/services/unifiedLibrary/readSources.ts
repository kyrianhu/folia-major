import type { LocalSong, SongResult } from '../../types';
import type { ProviderCollection } from '../../types/onlineMusic';
import type { UnifiedScope } from '../../stores/useUnifiedLibrarySettingsStore';
import type { LibraryVersion } from '../../utils/unifiedLibrary';
import { getPlaybackSourceRef } from '../../utils/appPlaybackGuards';
import { LIST_ROW_COVER_SIZE, buildLocalQueue, buildUnifiedNavidromeSong, type LocalLibraryDisplayCatalog } from '../playbackAdapters';
import { getNavidromeConfig, navidromeApi } from '../navidromeService';
import { omni } from '../onlineMusic/omni';

// src/services/unifiedLibrary/readSources.ts
// 各来源收哪些歌、怎么整个读出来。在线平台：「喜欢的歌」那张歌单（没有的用它第一张自己的歌单，例如「全部歌曲」），
// 选了「加上我建的歌单」再读那些。只读，什么都不改。

const PAGE_SIZE = 100;
// 一张歌单不会有这么多页；音源的 hasMore 一直为真时不让它读个没完。
const MAX_PAGES = 200;

export type SourceRead = { versions: LibraryVersion[]; liked: Set<string> };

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

const readCollection = async (collection: ProviderCollection, stillWanted: () => boolean): Promise<SongResult[]> => {
    const songs: SongResult[] = [];
    let offset = 0;
    for (let page = 0; page < MAX_PAGES && stillWanted(); page += 1) {
        const answer = await omni.getCollectionTracks(collection, { limit: PAGE_SIZE, offset });
        songs.push(...answer.items);
        if (!answer.hasMore) break;
        // 说还有却没往前走：没读全也收下，总表下次刷新再补。
        if (answer.items.length === 0 || answer.nextOffset <= offset) break;
        offset = answer.nextOffset;
    }
    return songs;
};

/** 这个平台的账号里，总表要读的几张歌单；第一张是「喜欢」。 */
export const collectionsToRead = (collections: readonly ProviderCollection[], scope: UnifiedScope): { liked: ProviderCollection | null; others: ProviderCollection[] } => {
    const playlists = collections.filter(collection => collection.type === 'playlist');
    const owned = playlists.filter(collection => collection.isOwned === true && collection.isLiked !== true);
    const liked = playlists.find(collection => collection.isLiked === true) ?? null;
    if (scope === 'owned') return { liked, others: owned };
    return { liked, others: liked ? [] : owned.slice(0, 1) };
};

export const readOnlineSource = async (
    collections: readonly ProviderCollection[],
    scope: UnifiedScope,
    stillWanted: () => boolean,
): Promise<SourceRead> => {
    const { liked, others } = collectionsToRead(collections, scope);
    const likedSongs = liked ? await readCollection(liked, stillWanted) : [];
    const rest: SongResult[] = [];
    for (const collection of others) {
        if (!stillWanted()) break;
        try {
            rest.push(...await readCollection(collection, stillWanted));
        } catch (error) {
            // 一张歌单读不出来不拖累其余的。
            console.warn('[UnifiedLibrary] a playlist could not be read', error);
        }
    }
    const likedVersions = versionsOf(likedSongs);
    return { versions: versionsOf([...likedSongs, ...rest]), liked: new Set(likedVersions.map(version => version.key)) };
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
