import { describe, expect, it } from 'vitest';
import { isSameSearchSong, mergeAggregateSearch, normalizeForMatch, type AggregateSearchGroup } from '@/utils/aggregateSearch';
import type { UnifiedSong } from '@/types';

// test/unit/utils/aggregateSearch.test.ts
// 「全部来源」搜索的合并：什么算同一首、各来源轮流排、翻页时已有的行不动。

const song = (source: string, id: string, name: string, artists: string[], durationMs = 200000): UnifiedSong => ({
    id, name, durationMs, artists: artists.map(artist => ({ id: artist, name: artist })), source,
} as unknown as UnifiedSong);
const sourceOf = (track: UnifiedSong) => (track as unknown as { source: string }).source;
const keyOf = (track: UnifiedSong) => `${sourceOf(track)}:${track.id}`;
const merge = (groups: readonly AggregateSearchGroup[], ...pages: UnifiedSong[][]) => (
    mergeAggregateSearch(groups, pages.map((songs, index) => ({ source: String(index), songs })), sourceOf, keyOf)
);
const keys = (groups: readonly AggregateSearchGroup[]) => groups.map(group => [keyOf(group.song), ...group.alternates.map(keyOf)]);

describe('what counts as the same song', () => {
    it('ignores case, spaces, punctuation and width, and keeps what is in the brackets', () => {
        expect(normalizeForMatch('Hello, World！')).toBe(normalizeForMatch('hello world'));
        expect(normalizeForMatch('晴天（Live）')).toBe(normalizeForMatch('晴天 (live)'));
        expect(normalizeForMatch('晴天')).not.toBe(normalizeForMatch('晴天 (Live)'));
    });

    it('needs a shared artist, however the platform writes several of them', () => {
        expect(isSameSearchSong(song('a', '1', '晴天', ['周杰伦']), song('b', '2', '晴天', ['周杰伦']))).toBe(true);
        expect(isSameSearchSong(song('a', '1', '珊瑚海', ['周杰伦', 'Lara']), song('b', '2', '珊瑚海', ['周杰伦 / Lara梁心颐']))).toBe(true);
        expect(isSameSearchSong(song('a', '1', '晴天', ['周杰伦']), song('b', '2', '晴天', ['Lucky小爱']))).toBe(false);
        expect(isSameSearchSong(song('a', '1', '晴天', []), song('b', '2', '晴天', []))).toBe(false);
    });

    it('tells versions apart by their length, when both are known', () => {
        expect(isSameSearchSong(song('a', '1', 'x', ['y'], 200000), song('b', '2', 'x', ['y'], 202500))).toBe(true);
        expect(isSameSearchSong(song('a', '1', 'x', ['y'], 200000), song('b', '2', 'x', ['y'], 260000))).toBe(false);
        expect(isSameSearchSong(song('a', '1', 'x', ['y'], 200000), song('b', '2', 'x', ['y'], 0))).toBe(true);
    });

    it('does not take two names made only of punctuation for one song', () => {
        expect(isSameSearchSong(song('a', '1', '...', ['y']), song('b', '2', '???', ['y']))).toBe(false);
    });
});

describe('merging pages', () => {
    it('takes the sources in turn and folds the same song into the first source that has it', () => {
        const { groups } = merge(
            [],
            [song('local', '1', '晴天', ['周杰伦'])],
            [song('qq', '1', '晴天', ['周杰伦']), song('qq', '2', '稻香', ['周杰伦'])],
            [song('netease', '1', '夜曲', ['周杰伦']), song('netease', '2', '晴天', ['周杰伦'])],
        );
        expect(keys(groups)).toEqual([['local:1', 'qq:1', 'netease:2'], ['netease:1'], ['qq:2']]);
    });

    it('keeps two entries of one platform apart', () => {
        const { groups } = merge([], [song('qq', '1', '晴天', ['周杰伦']), song('qq', '2', '晴天', ['周杰伦'])]);
        expect(keys(groups)).toEqual([['qq:1'], ['qq:2']]);
        // 第三个来源的同一首并进第一条；同一个来源不会在一条里出现两次。
        const next = merge(groups, [], [song('netease', '1', '晴天', ['周杰伦']), song('netease', '2', '晴天', ['周杰伦'])]);
        expect(keys(next.groups)).toEqual([['qq:1', 'netease:1'], ['qq:2', 'netease:2']]);
    });

    it('leaves the rows already shown where they are, and says which are new', () => {
        const first = merge([], [song('qq', '1', 'A', ['x'])], [song('netease', '1', 'B', ['x'])]);
        const second = merge(first.groups, [song('qq', '1', 'A', ['x']), song('qq', '2', 'B', ['x'])], [song('netease', '3', 'C', ['x'])]);
        expect(keys(second.groups)).toEqual([['qq:1'], ['netease:1', 'qq:2'], ['netease:3']]);
        expect(second.added.map(group => keyOf(group.song))).toEqual(['netease:3']);
        // 上一页交出去的那份没有被改。
        expect(keys(first.groups)).toEqual([['qq:1'], ['netease:1']]);
    });
});
