import type { SongResult, UnifiedSong } from '../types';
import { isSameSong, songKeysOf, type SongKeys } from './sameSong';

// src/utils/aggregateSearch.ts
// 「全部来源」搜索的合并规则（纯函数）：各来源的结果按名次轮流取，同一首歌（歌名、歌手、时长都对得上）只占一行，
// 别的来源的那几首记成它的「另外的来源」。拿不准就不合并：多一行不碍事，把两首不同的歌并成一首就找不到了。

/** 一行：显示的那首，和别的来源里的同一首。 */
export type AggregateSearchGroup = { song: UnifiedSong; alternates: UnifiedSong[] };

/** 一个来源这一页的结果。排在前面的来源优先显示（本地、自己的服务器在最前）。 */
export type AggregateSearchPage = { source: string; songs: readonly UnifiedSong[] };

/** 认一首歌要看的那几样。 */
type SongIdentity = Pick<SongResult, 'name' | 'artists' | 'durationMs'> & { album?: { name?: string } };

/** 一首歌的比对键（规则见 sameSong.ts）。 */
export const searchSongKeys = (song: SongIdentity): SongKeys => songKeysOf({
    namings: [{
        title: song.name,
        artists: song.artists.map(artist => artist.name),
        ...(song.album?.name ? { album: song.album.name } : {}),
    }],
    durationMs: song.durationMs || 0,
});

/** 是不是同一首：歌名对得上、版本一样、至少有一位歌手相同、时长（都知道时）相差不大。 */
export const isSameSearchSong = (left: SongIdentity, right: SongIdentity): boolean => (
    isSameSong(searchSongKeys(left), searchSongKeys(right))
);

/**
 * 把各来源新到的一页并进已有的行：已有的行顺序不动（翻页时列表不跳），同一首记到它的 alternates，新的排在后面。
 * 同一个来源里的两首不互相合并：那是平台自己给的两条（不同专辑里的同一首）。`keyOf` 是歌的身份，同一首不重复记。
 * 回的是新数组；added 是这次新增的行。
 */
export const mergeAggregateSearch = (
    groups: readonly AggregateSearchGroup[],
    pages: readonly AggregateSearchPage[],
    sourceOf: (song: UnifiedSong) => string,
    keyOf: (song: UnifiedSong) => string,
): { groups: AggregateSearchGroup[]; added: AggregateSearchGroup[] } => {
    const next = groups.map(group => ({ song: group.song, alternates: [...group.alternates] }));
    const added: AggregateSearchGroup[] = [];
    const seen = new Set(next.flatMap(group => [group.song, ...group.alternates].map(keyOf)));
    const keysOfGroup = new Map<AggregateSearchGroup, SongKeys>();
    const byTitle = new Map<string, AggregateSearchGroup[]>();
    const index = (group: AggregateSearchGroup) => {
        const keys = searchSongKeys(group.song);
        keysOfGroup.set(group, keys);
        keys.titles.forEach(title => byTitle.set(title, [...(byTitle.get(title) ?? []), group]));
    };
    next.forEach(index);

    const longest = Math.max(0, ...pages.map(page => page.songs.length));
    for (let rank = 0; rank < longest; rank += 1) {
        for (const page of pages) {
            const song = page.songs.at(rank);
            if (!song) continue;
            const key = keyOf(song);
            if (seen.has(key)) continue;
            seen.add(key);
            const source = sourceOf(song);
            const songKeys = searchSongKeys(song);
            const same = [...songKeys.titles].flatMap(title => byTitle.get(title) ?? []).find(group => {
                const groupKeys = keysOfGroup.get(group);
                return groupKeys !== undefined
                    && [group.song, ...group.alternates].every(member => sourceOf(member) !== source)
                    && isSameSong(groupKeys, songKeys);
            });
            if (same) {
                same.alternates.push(song);
                continue;
            }
            const group: AggregateSearchGroup = { song, alternates: [] };
            next.push(group);
            added.push(group);
            index(group);
        }
    }
    return { groups: next, added };
};
