// sources/appleMusic/core/publicNames.ts（main 入口与安卓的 adapter 共用：只靠注入的 fetch，不碰 Electron）
// 一批歌在国区怎么写。走苹果公开的 iTunes 查询接口（https://itunes.apple.com/lookup），不带登录、不带账号的任何东西，
// 只发目录歌曲的数字 id。国区的商店不答歌曲，所以问台区、再拿没答出来的问港区：华语歌在那里写的就是中文原名（繁体），
// 宿主再换成简体。日本、欧美的歌那里照原名写，不换字形——「夜に駆ける」「紅蓮華」不能被改写。分类笼统看不出来的
// （原声带、流行、摇滚），再问一次歌手在国区是不是华语歌手。
// 接口大约每分钟收 20 次请求：一次问 100 首，两次之间隔 3.2 秒，被拒就把这一轮停下，答不出的给 null。

export interface PublicSongNaming {
    title: string;
    artists: string[];
    album?: string;
    traditional?: boolean;
}

export interface PublicNamesDeps {
    fetch(url: string): Promise<{ ok: boolean; json(): Promise<unknown> }>;
    wait(ms: number): Promise<void>;
    now(): number;
}

const STORES = ['tw', 'hk'] as const;
const PER_REQUEST = 100;
const GAP_MS = 3200;
/** 华语的分类：只有它们的繁体写法要换成简体。 */
const CHINESE_GENRE = /華語|华语|国语|國語|粵語|粤语|台語|闽南|閩南|客語|中國|中国/;
/** 一看就不是华语的分类。 */
const FOREIGN_GENRE = /日本|動畫|动画|動漫|韓國|韩国|演歌|J-Pop|K-Pop|Anime/i;
const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

const record = (value: unknown): Record<string, unknown> => (
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
);
const text = (value: unknown): string => (typeof value === 'string' ? value.slice(0, 1024).trim() : '');

type Found = { naming: PublicSongNaming; artistId: string; unsure: boolean };

const foundOf = (value: unknown): Found | null => {
    const item = record(value);
    const title = text(item.trackName);
    const artist = text(item.artistName);
    if (item.wrapperType !== 'track' || !title || !artist) return null;
    const album = text(item.collectionName).replace(/\s-\s(?:Single|EP)$/i, '');
    const genre = text(item.primaryGenreName);
    const written = `${title}${artist}`;
    const chinese = CHINESE_GENRE.test(genre) && !KANA.test(title);
    const artistId = typeof item.artistId === 'number' ? String(item.artistId) : '';
    return {
        naming: { title, artists: [artist], ...(album ? { album } : {}), ...(chinese ? { traditional: true } : {}) },
        artistId,
        unsure: !chinese && artistId !== '' && HAN.test(written) && !KANA.test(written) && !FOREIGN_GENRE.test(genre),
    };
};

/** 建一个查询器。同时只有一次请求在路上：几处一起问也排着队，守住间隔。 */
export const createPublicNames = (deps: PublicNamesDeps) => {
    let nextAt = 0;
    let chain: Promise<unknown> = Promise.resolve();

    const ask = async (ids: readonly string[], store: string, entity?: string): Promise<unknown[]> => {
        const pause = nextAt - deps.now();
        if (pause > 0) await deps.wait(pause);
        nextAt = deps.now() + GAP_MS;
        const response = await deps.fetch(`https://itunes.apple.com/lookup?id=${ids.join(',')}&country=${store}${entity ? `&entity=${entity}` : ''}`);
        if (!response.ok) throw new Error('The public lookup refused');
        const { results } = record(await response.json());
        return Array.isArray(results) ? results as unknown[] : [];
    };

    /** 这些歌手里，国区归在华语的。 */
    const chineseArtists = async (ids: readonly string[]): Promise<Set<string>> => {
        const chinese = new Set<string>();
        for (let start = 0; start < ids.length; start += PER_REQUEST) {
            for (const entry of await ask(ids.slice(start, start + PER_REQUEST), 'cn')) {
                const artist = record(entry);
                if (typeof artist.artistId === 'number' && CHINESE_GENRE.test(text(artist.primaryGenreName))) chinese.add(String(artist.artistId));
            }
        }
        return chinese;
    };

    const read = async (ids: readonly string[]): Promise<(PublicSongNaming | null)[]> => {
        const found = new Map<string, Found>();
        for (const store of STORES) {
            const missing = [...new Set(ids)].filter(id => /^\d{1,40}$/.test(id) && !found.has(id));
            for (let start = 0; start < missing.length; start += PER_REQUEST) {
                for (const entry of await ask(missing.slice(start, start + PER_REQUEST), store, 'song')) {
                    const song = foundOf(entry);
                    const { trackId } = record(entry);
                    if (song && typeof trackId === 'number') found.set(String(trackId), song);
                }
            }
        }
        const unsure = [...new Set([...found.values()].filter(song => song.unsure).map(song => song.artistId))];
        const chinese = unsure.length > 0 ? await chineseArtists(unsure) : new Set<string>();
        return ids.map(id => {
            const song = found.get(id);
            if (!song) return null;
            return song.unsure && chinese.has(song.artistId) ? { ...song.naming, traditional: true } : song.naming;
        });
    };

    return (ids: readonly string[]): Promise<(PublicSongNaming | null)[]> => {
        const work = chain.then(() => read(ids));
        chain = work.catch(() => undefined);
        return work;
    };
};
