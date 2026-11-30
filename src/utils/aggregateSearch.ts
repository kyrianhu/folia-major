import type { SongResult, UnifiedSong } from '../types';

// src/utils/aggregateSearch.ts
// 「全部来源」搜索的合并规则（纯函数）：各来源的结果按名次轮流取，同一首歌（歌名、歌手、时长都对得上）只占一行，
// 别的来源的那几首记成它的「另外的来源」。拿不准就不合并：多一行不碍事，把两首不同的歌并成一首就找不到了。

/** 一行：显示的那首，和别的来源里的同一首。 */
export type AggregateSearchGroup = { song: UnifiedSong; alternates: UnifiedSong[] };

/** 一个来源这一页的结果。排在前面的来源优先显示（本地、自己的服务器在最前）。 */
export type AggregateSearchPage = { source: string; songs: readonly UnifiedSong[] };

/** 两边都知道时长时，差不超过这么多才算同一首。 */
const SAME_DURATION_MS = 3000;

/**
 * 比对用的写法：全半角统一、去掉大小写、空白和标点。括号里的字留着——「(Live)」「(伴奏)」是另一个版本，
 * 全角半角括号写法不同的仍然对得上。
 */
export const normalizeForMatch = (text: string): string => (
    text.normalize('NFKC').toLowerCase().replace(/[\s'"`’‘“”·・.,，。!！?？:：;；\-–—_/\\&+()[\]【】（）《》]/g, '')
);

/** 认一首歌要看的那几样。 */
type SongIdentity = Pick<SongResult, 'name' | 'artists' | 'durationMs'>;

const artistNames = (song: SongIdentity): string[] => {
    const names = song.artists.map(artist => artist.name);
    // 有的来源把几位歌手写在一个名字里（「A / B」「A、B」）。
    return names
        .flatMap(name => name.split(/\s*(?:\/|、|,|，|;|；|&|\bfeat\.?\b|\bft\.?\b)\s*/i))
        .map(normalizeForMatch)
        .filter(Boolean);
};

/** 是不是同一首：歌名写法一致、至少有一位歌手相同、时长（都知道时）相差不大。 */
export const isSameSearchSong = (left: SongIdentity, right: SongIdentity): boolean => {
    const title = normalizeForMatch(left.name);
    if (!title || title !== normalizeForMatch(right.name)) return false;
    const leftArtists = artistNames(left);
    const rightArtists = new Set(artistNames(right));
    if (!leftArtists.some(name => rightArtists.has(name))) return false;
    const leftMs = left.durationMs || 0;
    const rightMs = right.durationMs || 0;
    return !leftMs || !rightMs || Math.abs(leftMs - rightMs) <= SAME_DURATION_MS;
};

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
    const byTitle = new Map<string, AggregateSearchGroup[]>();
    const index = (group: AggregateSearchGroup) => {
        const title = normalizeForMatch(group.song.name);
        byTitle.set(title, [...(byTitle.get(title) ?? []), group]);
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
            const same = byTitle.get(normalizeForMatch(song.name))?.find(group => (
                [group.song, ...group.alternates].every(member => sourceOf(member) !== source)
                && isSameSearchSong(group.song, song)
            ));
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
