import type { FoliumSourceSong, FoliumSourceSongNaming } from '@folia/folium';
import { appleMusicCatalogSongId } from './appleMusicData';

// sources/appleMusic/client/appleMusicNames.ts
// 歌在国区怎么写：问 main 入口（查询器在 core/publicNames.ts，苹果公开的查询接口；安卓由 adapter 直接接上）。账号是哪个区的都一样问；没有目录 id 的
// （用户自己上传的）和别的地区答 null。

type NamesCall = (ids: string[]) => Promise<unknown>;

let call: NamesCall = () => Promise.resolve([]);

/** Connects the names to the main entry; the last one given is used. */
export const connectAppleMusicNames = (next: NamesCall): void => {
    call = next;
};

const catalogIdOf = (song: FoliumSourceSong): string => {
    try { return appleMusicCatalogSongId(song); } catch { return ''; }
};

export const getAppleMusicNamesIn = async (songs: FoliumSourceSong[], region: string): Promise<(FoliumSourceSongNaming | null)[]> => {
    const ids = songs.map(catalogIdOf);
    if (region !== 'cn' || !ids.some(Boolean)) return songs.map(() => null);
    const answer = await call(ids);
    return songs.map((_, index) => {
        const naming: unknown = Array.isArray(answer) ? answer[index] : null;
        return naming && typeof naming === 'object' ? naming as FoliumSourceSongNaming : null;
    });
};
