import { describe, expect, it, vi } from 'vitest';
import { createPublicNames } from '../../../sources/appleMusic/main/publicNames';

// test/unit/appleMusic/publicNames.test.ts
// 国区叫法的查询：先台区再港区、一次最多 100 首、两次之间隔 3.2 秒、只给华语歌标繁体、答不出的是 null、不带账号。

const track = (trackId: number, trackName: string, artistName: string, primaryGenreName: string, collectionName = 'Album - Single') => ({
    wrapperType: 'track', trackId, trackName, artistName, collectionName, primaryGenreName,
});

const build = (stores: Record<string, unknown[]>, ok = true) => {
    let clock = 0;
    const urls: string[] = [];
    const waits: number[] = [];
    const names = createPublicNames({
        fetch: vi.fn(async (url: string) => {
            urls.push(url);
            return { ok, json: async () => ({ results: stores[new URL(url).searchParams.get('country') ?? ''] ?? [] }) };
        }),
        wait: async ms => { waits.push(ms); clock += ms; },
        now: () => clock,
    });
    return { names, urls, waits };
};

describe('the public spelling lookup', () => {
    it('asks one store, then the other for what is missing, and answers in order', async () => {
        const { names, urls } = build({
            tw: [track(1603593399, '失物招領 (電影《以年為單位的戀愛》情感主題曲)', '蔡健雅', '華語流行樂')],
            hk: [track(2, 'Love Story', 'Taylor Swift', '流行')],
        });
        expect(await names(['2', '1603593399', 'i.upload', '9'])).toEqual([
            { title: 'Love Story', artists: ['Taylor Swift'], album: 'Album' },
            { title: '失物招領 (電影《以年為單位的戀愛》情感主題曲)', artists: ['蔡健雅'], album: 'Album', traditional: true },
            null,
            null,
        ]);
        expect(urls.map(url => `${new URL(url).searchParams.get('country')}:${new URL(url).searchParams.get('id')}`)).toEqual(['tw:2,1603593399,9', 'hk:2,9']);
    });

    it('does not mark Japanese songs as traditional Chinese', async () => {
        const { names } = build({ tw: [track(1, '紅蓮華', 'LiSA', '動畫'), track(2, 'さよなら', 'x', '華語流行樂')] });
        expect((await names(['1', '2'])).map(naming => naming?.traditional)).toEqual([undefined, undefined]);
    });

    it('asks about the artist where the genre does not say', async () => {
        const of = (trackId: number, name: string, artist: string, genre: string, artistId: number) => ({ ...track(trackId, name, artist, genre), artistId });
        const { names, urls } = build({
            tw: [of(1, '光年之外', '鄧紫棋', '原聲帶', 11), of(2, '群青日和', '東京事変', '搖滾', 12), of(3, 'Love Story', 'Taylor Swift', '流行樂', 13)],
            cn: [{ wrapperType: 'artist', artistId: 11, primaryGenreName: '国语流行' }, { wrapperType: 'artist', artistId: 12, primaryGenreName: '摇滚' }],
        });
        expect((await names(['1', '2', '3'])).map(naming => naming?.traditional)).toEqual([true, undefined, undefined]);
        expect(new URL(urls.at(-1)!).searchParams.get('id')).toBe('11,12');
    });

    it('asks a hundred at a time and spaces the requests out', async () => {
        const { names, urls, waits } = build({});
        await names(Array.from({ length: 150 }, (_, index) => String(index + 1)));
        expect(urls).toHaveLength(4);
        expect(waits).toEqual([3200, 3200, 3200]);
    });

    it('keeps the spacing between callers, and one refusal does not block the next', async () => {
        const refused = build({}, false);
        await expect(refused.names(['1'])).rejects.toThrow();
        await expect(refused.names(['1'])).rejects.toThrow();
        expect(refused.waits).toEqual([3200]);
    });

    it('passes over anything that is not a song', async () => {
        const { names } = build({ tw: [{ wrapperType: 'collection', collectionId: 5, artistName: 'x' }, null, 'junk', { wrapperType: 'track', trackId: 3 }] });
        expect(await names(['3', '5'])).toEqual([null, null]);
    });
});
