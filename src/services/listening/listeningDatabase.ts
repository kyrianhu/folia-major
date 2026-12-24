import Dexie, { type Table } from 'dexie';
import type { SongResult } from '../../types';
import type { ListenPlay } from './recommend';

// src/services/listening/listeningDatabase.ts
// 本机的收听记录（IndexedDB，名字 FoliaListeningDB），主页的推荐和总结从这里算：
// - plays：一次收听一行（自增 id），key 是 getPlaybackSongKey，at 是开始的时刻；
// - songs：听过的歌一行，主键同一个 key，存一份去掉歌词等大字段的 SongResult，曲库里没有的歌（搜索里点的）也能再放。
// 和 FoliaSongNotesDB 一样单独一个库：不给 KineticPlayerDB 升版本号，按类别清缓存也碰不到它。只记在本机，不上传。

export const LISTENING_DATABASE_NAME = 'FoliaListeningDB';

export type ListenPlayRow = ListenPlay & { id?: number };
export type ListenSongRow = { key: string; song: SongResult; lastAt: number };

/** 记录最多留这么多条、这么久；再多的从最旧的删。 */
export const MAX_PLAYS = 20_000;
export const MAX_PLAY_AGE_MS = 400 * 86_400_000;

export class ListeningDatabase extends Dexie {
    plays!: Table<ListenPlayRow, number>;
    songs!: Table<ListenSongRow, string>;

    constructor(name = LISTENING_DATABASE_NAME) {
        super(name);
        this.version(1).stores({
            plays: '++id, key, at',
            songs: 'key, lastAt',
        });
    }
}

let database: ListeningDatabase | null = null;

/** 用到时才开库。单测经 setListeningDatabaseForTest 换一个进来。 */
export const listeningDatabase = (): ListeningDatabase => {
    database ??= new ListeningDatabase();
    return database;
};

/** 单测用：换一个库（null：下次用到时按缺省的名字重开）。 */
export const setListeningDatabaseForTest = (next: ListeningDatabase | null): void => {
    database = next;
};

/** 存进库的那份歌：歌词、版权推荐这些大字段不留。 */
const snapshotOf = (song: SongResult): SongResult => {
    const { onlineLyricsState: _lyrics, noCopyrightRcmd: _rcmd, replayGain: _gain, ...rest } = song;
    return rest;
};

/** 每写入这么多次才做一次过期与条数裁剪，避免每次播歌都扫描索引。 */
const PRUNE_EVERY_WRITES = 20;
let writesSincePrune = 0;

/** 记一次收听；低频做一次太旧、太多的裁剪。 */
export const recordListen = async (song: SongResult, play: ListenPlay): Promise<void> => {
    const db = listeningDatabase();
    await db.transaction('rw', db.plays, db.songs, async () => {
        await db.plays.add(play);
        await db.songs.put({ key: play.key, song: snapshotOf(song), lastAt: play.at });
    });
    writesSincePrune += 1;
    if (writesSincePrune < PRUNE_EVERY_WRITES) return;
    writesSincePrune = 0;
    const count = await db.plays.count();
    if (count > MAX_PLAYS) {
        const extra = await db.plays.orderBy('at').limit(count - MAX_PLAYS).primaryKeys();
        await db.plays.bulkDelete(extra);
    }
    await db.plays.where('at').below(play.at - MAX_PLAY_AGE_MS).delete();
};

/** 全部记录与听过的歌，主页算推荐用。 */
export const readListening = async (): Promise<{ plays: ListenPlayRow[]; songs: ListenSongRow[] }> => {
    const db = listeningDatabase();
    const [plays, songs] = await Promise.all([db.plays.toArray(), db.songs.toArray()]);
    return { plays, songs };
};

/** 清空收听记录（设置里的「清除收听记录」）。 */
export const clearListening = async (): Promise<void> => {
    const db = listeningDatabase();
    await db.transaction('rw', db.plays, db.songs, async () => {
        await db.plays.clear();
        await db.songs.clear();
    });
};
