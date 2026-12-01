// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalSong, SongResult } from '@/types';
import type { ProviderCollection, ProviderSongNaming } from '@/types/onlineMusic';

// test/unit/unifiedLibrary/unifiedLibrary.test.ts
// 「我的音乐」的服务：读哪些歌单、放哪一处、国区叫法怎么查怎么用、去别的平台找什么、读失败和没答上来怎么办。
// 假的平台：us 是外区的（自己的播放器放，最高有损，能查国区名），cn 是国内的（无损）。

const SONGS: Record<string, SongResult[]> = {};
const searches: Array<{ source: string; query: string }> = [];
const cache = new Map<string, unknown>();
let searchResults: Record<string, SongResult[] | Error> = {};
let namesAnswer: (id: string) => ProviderSongNaming | null = () => null;
const namesAsked: string[][] = [];
let failRead = false;
const failLists = new Set<string>();

vi.mock('@/services/db', () => ({
    getFromCache: async (key: string) => cache.get(key) ?? null,
    saveToCache: async (key: string, value: unknown) => { cache.set(key, structuredClone(value)); },
}));
vi.mock('@/services/onlineMusic/crossSource', () => ({ participants: () => ({ ready: ['us', 'cn'], skipped: [] }) }));
vi.mock('@/services/onlineMusic/songAvailability', () => ({
    isSongUnavailable: (song: SongResult) => song.name.includes('taken down'),
    isSongShownUnplayable: (song: SongResult) => song.name.includes('taken down'),
}));
vi.mock('@/services/onlineMusic/omni', () => ({
    omni: {
        getProviderSummaries: () => [{ providerId: 'us' }, { providerId: 'cn' }],
        isProviderShown: () => true,
        getNameRegion: (id: string) => (id === 'cn' ? 'cn' : undefined),
        canNameSongsIn: (id: string) => id === 'us',
        getSongNamesIn: async (_id: string, songs: SongResult[]) => {
            namesAsked.push(songs.map(song => String(song.id)));
            return songs.map(song => namesAnswer(String(song.id)));
        },
        canPlaySong: () => true,
        canPlayExternally: (song: SongResult) => song.sourceRef?.kind === 'online' && song.sourceRef.providerId === 'us',
        resolveAudioQuality: (_id: string, level: string) => level,
        getProviderCapabilities: () => ({ playback: true }),
        getCollectionTracks: async (collection: ProviderCollection, page: { limit: number; offset: number }) => {
            if (failRead || failLists.has(String(collection.id))) throw new Error('offline');
            const songs = SONGS[String(collection.id)] ?? [];
            const items = songs.slice(page.offset, page.offset + page.limit);
            return { items, hasMore: page.offset + items.length < songs.length, nextOffset: page.offset + items.length };
        },
        searchProviderSongs: async (source: string, query: string) => {
            searches.push({ source, query });
            const answer = searchResults[source] ?? [];
            if (answer instanceof Error) throw answer;
            return { items: answer, hasMore: false, nextOffset: 0 };
        },
    },
}));

const song = (source: string, id: string, name: string, artist: string, durationMs = 246000, extra: Partial<SongResult> = {}): SongResult => ({
    id, name, artists: [{ id: '', name: artist }], album: { id: '', name: '' }, durationMs,
    sourceRef: { kind: 'online', providerId: source, mediaId: id }, ...extra,
} as SongResult);
const list = (providerId: string, id: string, extra: Partial<ProviderCollection> = {}): ProviderCollection => ({ providerId, id, name: id, type: 'playlist', ...extra });

const load = async () => {
    vi.resetModules();
    const [service, library, settings, accounts, known] = await Promise.all([
        import('@/services/unifiedLibrary/unifiedLibrary'),
        import('@/stores/useUnifiedLibraryStore'),
        import('@/stores/useUnifiedLibrarySettingsStore'),
        import('@/stores/useOnlineProviderAccountStore'),
        import('@/services/onlineMusic/knownVersions'),
    ]);
    const account = (providerId: string, collections: ProviderCollection[]) => accounts.useOnlineProviderAccountStore.getState().updateAccount(providerId, {
        status: 'authenticated', user: { id: `${providerId}-user`, nickname: 'x' }, collections,
    });
    account('us', [list('us', 'us-liked', { isLiked: true }), list('us', 'us-own', { isOwned: true })]);
    account('cn', [list('cn', 'cn-own', { isOwned: true }), list('cn', 'cn-liked', { isLiked: true, isOwned: true }), list('cn', 'cn-saved')]);
    const audio = await import('@/stores/useAudioSettingsStore');
    audio.useAudioSettingsStore.setState({ audioQuality: 'lossless' });
    return { ...service, store: library.useUnifiedLibraryStore, settings: settings.useUnifiedLibrarySettingsStore, accounts: accounts.useOnlineProviderAccountStore, knownVersionsOf: known.knownVersionsOf };
};
const shape = (rows: readonly { versions: readonly { key: string }[] }[]) => rows.map(row => row.versions.map(version => version.key));

beforeEach(() => {
    localStorage.clear();
    cache.clear();
    searches.length = 0;
    namesAsked.length = 0;
    searchResults = {};
    namesAnswer = () => null;
    failRead = false;
    failLists.clear();
    for (const key of Object.keys(SONGS)) delete SONGS[key];
    SONGS['us-liked'] = [song('us', '1', '失物招领', 'Tanya Chua', 246232), song('us', '2', 'Only here', 'Someone', 200000)];
    SONGS['us-own'] = [song('us', '3', 'In my list', 'Someone', 190000)];
    SONGS['cn-liked'] = [song('cn', '8', '失物招领', '蔡健雅', 246000)];
    SONGS['cn-own'] = [song('cn', '9', '自己建的歌单里的', '某人', 180000)];
});

describe('reading the sources', () => {
    it('reads the liked list of every signed-in platform, and one\'s own lists when asked to', async () => {
        const app = await load();
        await app.refreshUnifiedLibrary();
        expect(shape(app.unifiedRows()).flat().sort()).toEqual(['cn:8', 'us:1', 'us:2']);
        app.settings.getState().setScope('owned');
        await app.refreshUnifiedLibrary(true);
        expect(shape(app.unifiedRows()).flat().sort()).toEqual(['cn:8', 'cn:9', 'us:1', 'us:2', 'us:3']);
    });

    it('falls back to the first of one\'s own lists on a platform with no liked list', async () => {
        const app = await load();
        app.accounts.getState().updateAccount('us', { collections: [list('us', 'us-own', { isOwned: true }), list('us', 'us-liked', { isOwned: true })] });
        await app.refreshUnifiedLibrary();
        expect(shape(app.unifiedRows()).flat()).toContain('us:3');
    });

    it('reads the whole library of a platform that has one, with or without liked songs', async () => {
        const app = await load();
        SONGS['us-liked'] = [];
        app.accounts.getState().updateAccount('us', { collections: [
            list('us', 'us-own', { isOwned: true, isWholeLibrary: true }), list('us', 'us-liked', { isLiked: true }), list('us', 'us-other', { isOwned: true }),
        ] });
        await app.refreshUnifiedLibrary();
        expect(app.store.getState().sources.us).toMatchObject({ status: 'ready', liked: new Set() });
        expect(shape(app.unifiedRows()).flat()).toContain('us:3');
    });

    it('takes the library in when the liked list cannot be read, keeps what it read before, and reads again next time', async () => {
        const app = await load();
        const collections = [list('us', 'us-own', { isOwned: true, isWholeLibrary: true }), list('us', 'us-liked', { isLiked: true })];
        app.accounts.getState().updateAccount('us', { collections });
        failLists.add('us-liked');
        await app.refreshUnifiedLibrary();
        expect(app.store.getState().sources.us).toMatchObject({ status: 'error' });
        expect(shape(app.unifiedRows()).flat().sort()).toEqual(['cn:8', 'us:3']);
        failLists.clear();
        await app.refreshUnifiedLibrary();
        expect(app.store.getState().sources.us).toMatchObject({ status: 'ready' });
        failLists.add('us-own');
        await app.refreshUnifiedLibrary(true);
        expect(shape(app.unifiedRows()).flat().sort()).toEqual(['cn:8', 'us:1', 'us:2', 'us:3']);
    });

    it('keeps what it has when a platform does not answer, and drops a platform that signed out', async () => {
        const app = await load();
        await app.refreshUnifiedLibrary();
        failRead = true;
        await app.refreshUnifiedLibrary(true);
        expect(app.store.getState().sources.us).toMatchObject({ status: 'error' });
        expect(shape(app.unifiedRows()).flat()).toContain('us:2');
        app.accounts.getState().updateAccount('us', { status: 'anonymous' });
        await app.refreshUnifiedLibrary();
        expect(shape(app.unifiedRows()).flat()).toEqual(['cn:8']);
    });

    it('shows the stored copy at the next start while the platform cannot be reached', async () => {
        const first = await load();
        await first.refreshUnifiedLibrary();
        failRead = true;
        const next = await load();
        await next.refreshUnifiedLibrary();
        expect(shape(next.unifiedRows()).flat().sort()).toEqual(['cn:8', 'us:1', 'us:2']);
    });

    it('does not show one account\'s stored copy to another', async () => {
        await (await load()).refreshUnifiedLibrary();
        failRead = true;
        const next = await load();
        next.accounts.getState().updateAccount('us', { user: { id: 'other', nickname: 'y' } });
        await next.refreshUnifiedLibrary();
        expect(shape(next.unifiedRows()).flat()).toEqual(['cn:8']);
    });

    it('reads again at once when another account signs in, and drops what was being read for the first', async () => {
        const app = await load();
        await app.refreshUnifiedLibrary();
        SONGS['us-liked'] = [song('us', '77', 'Of the other account', 'x', 111000)];
        app.accounts.getState().updateAccount('us', { user: { id: 'other', nickname: 'y' } });
        await app.refreshUnifiedLibrary();
        expect(shape(app.unifiedRows()).flat().sort()).toEqual(['cn:8', 'us:77']);

        const slow = app.refreshUnifiedLibrary(true);
        SONGS['us-liked'] = [song('us', '78', 'Of the third', 'x', 112000)];
        app.accounts.getState().updateAccount('us', { user: { id: 'third', nickname: 'z' } });
        await slow;
        await app.refreshUnifiedLibrary();
        expect(shape(app.unifiedRows()).flat().sort()).toEqual(['cn:8', 'us:78']);
    });

    it('waits for the account\'s playlists instead of noting the platform as empty', async () => {
        const app = await load();
        app.accounts.getState().updateAccount('us', { collections: [] });
        await app.refreshUnifiedLibrary();
        expect(app.store.getState().sources).not.toHaveProperty('us');
        app.accounts.getState().updateAccount('us', { collections: [list('us', 'us-liked', { isLiked: true })] });
        await app.refreshUnifiedLibrary();
        expect(shape(app.unifiedRows()).flat()).toContain('us:1');
    });

    it('asks nothing of the network beyond the lists unless told to', async () => {
        const app = await load();
        await app.refreshUnifiedLibrary();
        await Promise.resolve();
        expect(namesAsked).toEqual([]);
        expect(searches).toEqual([]);
    });
});

describe('the region\'s names', () => {
    const looked: Record<string, ProviderSongNaming> = { 1: { title: '失物招領 (電影《以年為單位的戀愛》情感主題曲)', artists: ['蔡健雅'], traditional: true } };

    it('looks them up once, writes them in simplified characters, and merges by them', async () => {
        namesAnswer = id => looked[id] ?? null;
        const app = await load();
        app.settings.getState().setDomesticNames(true);
        await app.refreshUnifiedLibrary();
        await vi.waitFor(() => expect(app.store.getState().names).toHaveProperty('us:2'));
        expect(app.store.getState().names['us:1']).toEqual({ title: '失物招领 (电影《以年为单位的恋爱》情感主题曲)', artists: ['蔡健雅'] });
        expect(shape(app.unifiedRows())).toContainEqual(['us:1', 'cn:8']);
        await app.refreshUnifiedLibrary(true);
        expect(namesAsked).toEqual([['1', '2']]);

        const next = await load();
        next.settings.getState().setDomesticNames(true);
        await next.refreshUnifiedLibrary();
        expect(next.store.getState().names['us:1']?.artists).toEqual(['蔡健雅']);
        expect(namesAsked).toHaveLength(1);
    });

    it('shows a domestic platform\'s own spelling before the looked-up one, and the song stays the same song', async () => {
        namesAnswer = id => looked[id] ?? null;
        const app = await load();
        app.settings.getState().setDomesticNames(true);
        await app.refreshUnifiedLibrary();
        await vi.waitFor(() => expect(app.unifiedRows()).toHaveLength(2));
        const row = app.unifiedRows().find(entry => entry.versions.length === 2)!;
        app.settings.getState().setPrefer('order');
        app.settings.getState().setOrder(['us', 'cn']);
        expect(app.rowSong(row)).toMatchObject({ id: '1', name: '失物招领', artists: [{ name: '蔡健雅' }], sourceRef: { providerId: 'us' } });
        app.settings.getState().setDomesticNames(false);
        expect(app.rowSong(row).artists[0].name).toBe('Tanya Chua');
    });

    it('asks again later when the lookup could not be reached', async () => {
        namesAnswer = () => { throw new Error('limited'); };
        const app = await load();
        app.settings.getState().setDomesticNames(true);
        await app.refreshUnifiedLibrary();
        await vi.waitFor(() => expect(namesAsked).toHaveLength(1));
        expect(app.store.getState().names).toEqual({});
        expect(app.store.getState().naming).toBeNull();
    });
});

describe('which version plays', () => {
    it('takes the lossless one over the one that only streams lossy, unless the order is asked for', async () => {
        SONGS['us-liked'] = [song('us', '1', '失物招领', '蔡健雅', 246232)];
        const app = await load();
        await app.refreshUnifiedLibrary();
        const [row] = app.unifiedRows();
        app.settings.getState().setOrder(['us', 'cn']);
        expect(app.rankRow(row.versions).map(version => version.source)).toEqual(['cn', 'us']);
        app.settings.getState().setPrefer('order');
        expect(app.rankRow(row.versions).map(version => version.source)).toEqual(['us', 'cn']);
    });

    it('ranks a local file by what it is', async () => {
        SONGS['us-liked'] = [];
        const app = await load();
        const file = (fileName: string, bitrate: number): LocalSong => ({
            id: fileName, fileName, filePath: fileName, duration: 246000, fileSize: 1, mimeType: '', bitrate, addedAt: 1, title: '失物招领', titleOrigin: 'import',
            importedMetadata: { artistNames: ['蔡健雅'] }, 
        } as unknown as LocalSong);
        app.setUnifiedLocalLibrary({ songs: [file('a.mp3', 320000)], catalog: undefined });
        await app.refreshUnifiedLibrary();
        const ranked = () => app.rankRow(app.unifiedRows()[0].versions).map(version => version.source);
        expect(ranked()).toEqual(['cn', 'local']);
        app.setUnifiedLocalLibrary({ songs: [file('a.flac', 900000)], catalog: undefined });
        expect(ranked()).toEqual(['local', 'cn']);
        // 登出的平台立刻不在表里，排过的顺序还留着。
        app.settings.getState().setOrder(['cn', 'local']);
        app.accounts.getState().updateAccount('cn', { status: 'anonymous' });
        app.setUnifiedLocalLibrary({ songs: [file('a.mp3', 128000)], catalog: undefined });
        expect(ranked()).toEqual(['local']);
    });

    it('goes by what the platform lets the account play, where the song says it', async () => {
        SONGS['us-liked'] = [song('us', '1', '失物招领', '蔡健雅', 246232)];
        SONGS['cn-liked'] = [song('cn', '8', '失物招领', '蔡健雅', 246000, {
            sourceRef: { kind: 'online', providerId: 'cn', mediaId: '8', providerData: { privilege: { pl: 0 } } },
        })];
        const app = await load();
        await app.refreshUnifiedLibrary();
        expect(app.rankRow(app.unifiedRows()[0].versions).map(version => version.source)).toEqual(['us', 'cn']);
    });

    it('offers the other versions of a row when its song cannot play', async () => {
        SONGS['us-liked'] = [song('us', '1', '失物招领', '蔡健雅', 246232)];
        const app = await load();
        await app.refreshUnifiedLibrary();
        expect(app.knownVersionsOf(SONGS['us-liked'][0]).map(entry => entry.id)).toEqual(['8']);
        expect(app.knownVersionsOf(song('us', 'unknown', 'x', 'y'))).toEqual([]);
    });
});

describe('looking on the other platforms', () => {
    const deps = { search: async (source: string, query: string) => {
        searches.push({ source, query });
        const answer = searchResults[source] ?? [];
        if (answer instanceof Error) throw answer;
        return answer;
    }, wait: async () => undefined };

    const ready = async () => {
        const app = await load();
        await app.refreshUnifiedLibrary();
        app.settings.setState({ matchOnline: true });
        return app;
    };

    it('looks only for what has no lossless version, and takes only what is surely the same song', async () => {
        searchResults.cn = [
            song('cn', '20', 'Only here (Live)', 'Someone', 200000),
            song('cn', '21', 'Only here', 'Somebody Else', 200000),
            song('cn', '22', 'Only here', 'Someone', 0),
            song('cn', '23', 'Only here', 'Someone', 200900),
        ];
        const app = await ready();
        await app.matchOnline(app.unifiedRows(), deps);
        expect(searches.map(entry => entry.query).sort()).toEqual(['Only here Someone', '失物招领 Tanya Chua']);
        expect(shape(app.unifiedRows())).toContainEqual(['us:2', 'cn:23']);
        const row = app.unifiedRows().find(entry => entry.id === 'us:2')!;
        expect(app.rankRow(row.versions)[0].source).toBe('cn');
    });

    it('does not ask again for what it looked for, also at the next start', async () => {
        const app = await ready();
        await app.matchOnline(app.unifiedRows(), deps);
        const asked = searches.length;
        await app.matchOnline(app.unifiedRows(), deps);
        expect(searches).toHaveLength(asked);
        const next = await ready();
        await next.matchOnline(next.unifiedRows(), deps);
        expect(searches).toHaveLength(asked);
    });

    it('gives a platform that keeps failing a rest, and does not note its songs as missing', async () => {
        SONGS['us-liked'] = Array.from({ length: 6 }, (_, index) => song('us', `u${index}`, `Song ${index}`, 'Someone', 200000));
        searchResults.cn = new Error('limited');
        const app = await ready();
        await app.matchOnline(app.unifiedRows(), deps);
        expect(searches).toHaveLength(3);
        expect(app.store.getState().found).toEqual({});
        expect(app.store.getState().matching).toBeNull();
    });

    it('stops as soon as it is turned off', async () => {
        SONGS['us-liked'] = Array.from({ length: 6 }, (_, index) => song('us', `u${index}`, `Song ${index}`, 'Someone', 200000));
        const app = await ready();
        await app.matchOnline(app.unifiedRows(), { ...deps, search: async (source, query) => {
            app.settings.setState({ matchOnline: false });
            return deps.search(source, query);
        } });
        expect(searches).toHaveLength(1);
    });

    it('does not look where the account could not play lossless anyway', async () => {
        const app = await ready();
        const audio = await import('@/stores/useAudioSettingsStore');
        audio.useAudioSettingsStore.setState({ audioQuality: 'high' });
        await app.matchOnline(app.unifiedRows(), deps);
        expect(searches).toEqual([]);
    });
});
