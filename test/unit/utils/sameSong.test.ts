import { describe, expect, it } from 'vitest';
import { isSameSong, songKeysOf, type SongNaming } from '../../../src/utils/sameSong';

// test/unit/utils/sameSong.test.ts
// 跨平台认同一首歌的规则：外区写法、繁简、影视曲说明、合作者要能对上；伴奏、现场、重混、分段不能并进原曲。

const keys = (title: string, artists: string | string[], durationMs: number, extra: { album?: string; isrc?: string; also?: SongNaming[] } = {}) => songKeysOf({
    namings: [{ title, artists: [artists].flat(), ...(extra.album ? { album: extra.album } : {}) }, ...(extra.also ?? [])],
    durationMs,
    ...(extra.isrc ? { isrc: extra.isrc } : {}),
});
const same = (left: ReturnType<typeof keys>, right: ReturnType<typeof keys>) => isSameSong(left, right) && isSameSong(right, left);

describe('the same song written differently', () => {
    it.each([
        ['traditional and simplified', keys('過渡期', '小宇 宋念宇', 275640), keys('过渡期', '小宇-宋念宇', 275000)],
        ['part of the artist name', keys('過渡期', '小宇 宋念宇', 275640), keys('过渡期', '小宇', 275000)],
        ['a film note on one side', keys('失物招领 (电影《以年为单位的恋爱》情感主题曲)', '蔡健雅', 246232), keys('失物招领', '蔡健雅', 246000)],
        ['featured artists', keys('FIRESTARTER (feat. Sophie)', 'K/DA, League of Legends Music', 180000), keys('FIRESTARTER', ['K/DA', 'Sophie'], 181500)],
        ['full and half width', keys('Ｓｔａｙ', '李玖哲', 238468), keys('stay', '李玖哲', 238000)],
        ['two names of the artist in one field', keys('How You Like That', 'BLACKPINK (블랙핑크)', 181000), keys('How You Like That', 'BLACKPINK', 181300)],
        ['a dashed note', keys('Stay - Original Song', 'A', 100000), keys('Stay', 'A', 100000)],
    ])('%s', (_label, left, right) => expect(same(left, right)).toBe(true));

    it('takes any of the known namings', () => {
        const foreign = keys('失物招领', 'タニア・チュア', 246232, { also: [{ title: '失物招領', artists: ['蔡健雅'] }] });
        expect(same(foreign, keys('失物招领', '蔡健雅', 246000))).toBe(true);
    });

    it('takes an artist written in another script only with the album and a close length', () => {
        const foreign = keys('失物招领', 'タニア・チュア', 246232, { album: '失物招领 (电影《以年为单位的恋爱》情感主题曲) - Single' });
        expect(same(foreign, keys('失物招领', '蔡健雅', 246000, { album: '失物招领' }))).toBe(true);
        expect(same(foreign, keys('失物招领', '蔡健雅', 246000, { album: '别的专辑' }))).toBe(false);
        expect(same(foreign, keys('失物招领', '蔡健雅', 243500, { album: '失物招领' }))).toBe(false);
        // 两边都是汉字名却对不上：是翻唱，不是另一种叫法。
        expect(same(keys('失物招领', '张三', 246232, { album: '失物招领' }), keys('失物招领', '蔡健雅', 246000, { album: '失物招领' }))).toBe(false);
    });

    it('trusts the recording code over the spelling, but not over the version', () => {
        expect(same(keys('A', 'x', 200000, { isrc: 'TWA531200001' }), keys('B', 'y', 205000, { isrc: 'twa531200001' }))).toBe(true);
        expect(same(keys('A (Live)', 'x', 200000, { isrc: 'TWA531200001' }), keys('A', 'x', 200000, { isrc: 'TWA531200001' }))).toBe(false);
    });
});

describe('songs that are not the same', () => {
    it.each([
        ['the instrumental', keys('失物招领 (电影《以年为单位的恋爱》情感主题曲)', '蔡健雅', 246232), keys('失物招领 (电影《以年为单位的恋爱》情感主题曲) [伴奏版]', '蔡健雅', 246232)],
        ['a bare instrumental suffix', keys('小蝴蝶', '姚晓棠', 255000), keys('小蝴蝶 伴奏', '姚晓棠', 255000)],
        ['a live take', keys('Stay', '李玖哲', 238468), keys('Stay (Live)', '李玖哲', 238468)],
        ['a dashed live take', keys('Stay', 'A', 200000), keys('Stay - Live at Tokyo', 'A', 200000)],
        ['a remix', keys('Stay', 'A', 200000), keys('Stay (XY Remix)', 'A', 200000)],
        ['a guitar version', keys('In Between', '小宇', 261290), keys('In Between (Guitar Version)', '小宇', 261290)],
        ['a Cantonese version', keys('红豆', '王菲', 200000), keys('红豆 (粤语)', '王菲', 200000)],
        ['another part', keys('Suite (Part 1)', 'A', 200000), keys('Suite (Part 2)', 'A', 200000)],
        ['a cover', keys('晴天', '周杰伦', 269000), keys('晴天', '别人', 269000)],
        ['another length', keys('晴天', '周杰伦', 269000), keys('晴天', '周杰伦', 275000)],
        ['another title', keys('晴天', '周杰伦', 269000), keys('阴天', '周杰伦', 269000)],
    ])('%s', (_label, left, right) => expect(same(left, right)).toBe(false));

    it('does not read a version out of the title itself', () => {
        expect(same(keys('Live and Let Die', 'Wings', 192000), keys('Live and Let Die', 'Wings', 192500))).toBe(true);
        expect(songKeysOf({ namings: [{ title: 'Live and Let Die', artists: ['Wings'] }], durationMs: 0 }).version).toBe('');
    });
});
