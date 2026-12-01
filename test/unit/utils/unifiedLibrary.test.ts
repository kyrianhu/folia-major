import { describe, expect, it } from 'vitest';
import type { SongResult } from '../../../src/types';
import {
    completeOrder, domesticNaming, mergeLibrary, placeInOrder, rankVersions, rowMatches, withNaming,
    type LibrarySourceSongs, type LibraryVersion, type SongKnowledge,
} from '../../../src/utils/unifiedLibrary';

// test/unit/utils/unifiedLibrary.test.ts
// 「我的音乐」总表：怎么并成一行、放哪一处、按哪种写法显示。

const version = (source: string, id: string, name: string, artist: string, durationMs = 200000, album = ''): LibraryVersion => ({
    key: `${source}:${id}`,
    source,
    song: { id, name, artists: [{ id: '', name: artist }], album: { id: '', name: album }, durationMs } as SongResult,
});
const from = (source: string, ...versions: LibraryVersion[]): LibrarySourceSongs => ({ source, versions, liked: new Set(versions.map(entry => entry.key)) });
const shape = (rows: ReturnType<typeof mergeLibrary>) => rows.map(row => row.versions.map(entry => entry.key));
const nothing = () => undefined;

describe('merging the sources', () => {
    it('takes them in turn and folds the same song into one row', () => {
        const rows = mergeLibrary([
            from('us', version('us', '1', '過渡期', '小宇 宋念宇'), version('us', '2', 'Only here', 'X')),
            from('cn', version('cn', '9', '别的歌', '某人'), version('cn', '8', '过渡期', '小宇-宋念宇')),
        ], nothing);
        expect(shape(rows)).toEqual([['us:1', 'cn:8'], ['cn:9'], ['us:2']]);
        expect([...rows[0].liked]).toEqual(['us', 'cn']);
    });

    it('needs the looked-up naming where the foreign one says nothing in common', () => {
        const foreign = version('us', '1', 'The Lost', 'Tanya Chua', 246232);
        const domestic = version('cn', '2', '失物招领', '蔡健雅', 246000);
        expect(shape(mergeLibrary([from('us', foreign), from('cn', domestic)], nothing))).toHaveLength(2);
        const known = (entry: LibraryVersion): SongKnowledge | undefined => (
            entry.key === 'us:1' ? { namings: [{ title: '失物招領', artists: ['蔡健雅'] }] } : undefined
        );
        expect(shape(mergeLibrary([from('us', foreign), from('cn', domestic)], known))).toEqual([['us:1', 'cn:2']]);
    });

    it('matches any version already in the row, not only the first', () => {
        const rows = mergeLibrary([
            from('us', version('us', '1', 'The Lost', 'Tanya Chua', 246232)),
            from('jp', version('jp', '1', 'The Lost', 'Tanya Chua', 246000)),
            from('cn', version('cn', '1', '失物招领', '蔡健雅', 246100)),
        ], entry => (entry.key === 'jp:1' ? { namings: [{ title: '失物招领', artists: ['蔡健雅'] }] } : undefined));
        expect(shape(rows)).toEqual([['us:1', 'jp:1', 'cn:1']]);
    });

    it('folds duplicates of one platform only when they are the same length', () => {
        expect(shape(mergeLibrary([from('us', version('us', '1', 'A', 'x', 255000), version('us', '2', 'A', 'x', 255000))], nothing))).toEqual([['us:1', 'us:2']]);
        expect(shape(mergeLibrary([from('us', version('us', '1', 'A', 'x', 255000), version('us', '2', 'A', 'x', 257500))], nothing))).toEqual([['us:1'], ['us:2']]);
    });

    it('lists a song that is in two lists of a source once', () => {
        const song = version('us', '1', 'A', 'x');
        expect(shape(mergeLibrary([{ source: 'us', versions: [song, song], liked: new Set([song.key]) }], nothing))).toEqual([['us:1']]);
    });

    it('attaches what was found online, unless it is already in the library', () => {
        const foreign = version('us', '1', 'Unreadable', 'x');
        const found = version('cn', '5', '另一种写法', '某人');
        expect(shape(mergeLibrary([from('us', foreign)], nothing, entry => (entry.key === 'us:1' ? [found] : [])))).toEqual([['us:1', 'cn:5']]);
        const rows = mergeLibrary([from('cn', found), from('us', foreign)], nothing, entry => (entry.key === 'us:1' ? [found] : []));
        expect(rows.flatMap(row => row.versions.map(entry => entry.key)).filter(key => key === 'cn:5')).toHaveLength(1);
    });

    it('recognises one recording by its code', () => {
        const rows = mergeLibrary([
            from('a', version('a', '1', 'A', 'x')), from('b', version('b', '1', 'B', 'y')),
        ], () => ({ isrc: 'TWA531200001' }));
        expect(shape(rows)).toEqual([['a:1', 'b:1']]);
    });
});

describe('which version plays', () => {
    const versions = [version('us', '1', 'A', 'x'), version('cn', '1', 'A', 'x'), version('local', '1', 'A', 'x')];
    const tiers: Record<string, number> = { us: 2, cn: 3, local: 3 };
    const tierOf = (entry: LibraryVersion) => tiers[entry.source];
    const ranked = (mode: 'quality' | 'order', order: string[], tier = tierOf) => rankVersions(versions, { mode, order }, tier).map(entry => entry.source);

    it('prefers the better sound and breaks ties by the order', () => {
        expect(ranked('quality', ['us', 'local', 'cn'])).toEqual(['local', 'cn', 'us']);
        expect(ranked('quality', [])).toEqual(['cn', 'local', 'us']);
    });
    it('goes by the order alone when asked to', () => expect(ranked('order', ['us', 'local', 'cn'])).toEqual(['us', 'local', 'cn']));
    it('puts what cannot play last either way', () => {
        const dead = (entry: LibraryVersion) => (entry.source === 'local' ? -1 : tierOf(entry));
        expect(ranked('order', ['local', 'us', 'cn'], dead)).toEqual(['us', 'cn', 'local']);
        expect(ranked('quality', ['local'], dead)).toEqual(['cn', 'us', 'local']);
    });
});

describe('the order of the sources', () => {
    it('keeps what is stored and adds what is new', () => expect(completeOrder(['b', 'gone'], ['a', 'b'])).toEqual(['b', 'gone', 'a']));
    it('puts the arranged ones back where the shown ones were', () => {
        expect(placeInOrder(['a', 'gone', 'b'], ['b', 'a'])).toEqual(['b', 'gone', 'a']);
        expect(placeInOrder(['a'], ['new', 'a'])).toEqual(['new', 'a']);
        expect(placeInOrder([], ['a', 'b'])).toEqual(['a', 'b']);
    });
});

describe('the domestic naming', () => {
    const foreign = version('us', '1', 'The Lost', 'Tanya Chua');
    const domestic = version('cn', '1', '失物招领', '蔡健雅');
    const looked = { title: '失物招領查到的', artists: ['蔡健雅'] };

    it('is the domestic platform\'s own where there is one, then the looked-up one', () => {
        expect(domesticNaming([foreign, domestic], source => source === 'cn', () => looked)?.title).toBe('失物招领');
        expect(domesticNaming([foreign], source => source === 'cn', () => looked)?.title).toBe('失物招領查到的');
        expect(domesticNaming([foreign], source => source === 'cn', nothing)).toBeUndefined();
    });

    it('changes the names only, and keeps the artists\' links where the count agrees', () => {
        const song = { ...foreign.song, artists: [{ id: '7', name: 'Tanya Chua' }] } as SongResult;
        expect(withNaming(song, looked)).toMatchObject({ id: '1', name: '失物招領查到的', artists: [{ id: '7', name: '蔡健雅' }] });
        expect(withNaming(song, { title: 'x', artists: ['a', 'b'] }).artists).toEqual([{ id: '', name: 'a' }, { id: '', name: 'b' }]);
        expect(withNaming(song, undefined)).toBe(song);
        expect(withNaming(song, { title: 'The Lost', artists: [] })).toBe(song);
    });

    it('lets the filter find a row by any of its names', () => {
        const [row] = mergeLibrary([from('us', foreign)], nothing, () => [domestic]);
        expect(rowMatches(row, '蔡健雅')).toBe(true);
        expect(rowMatches(row, 'tanya')).toBe(true);
        expect(rowMatches(row, '查到的', '查到的名字')).toBe(true);
        expect(rowMatches(row, '周杰伦')).toBe(false);
    });
});
