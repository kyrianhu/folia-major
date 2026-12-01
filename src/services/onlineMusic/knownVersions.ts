import type { SongResult, UnifiedSong } from '../../types';

// src/services/onlineMusic/knownVersions.ts
// 已经认定是同一首的别处版本（总表里并成一行的那些），按该先放哪一处排好。总表的服务登记，换音源的规则来问：
// 换音源在播放的启动闭包里，总表不在，所以中间隔这一格。

let readKnown: (song: SongResult) => UnifiedSong[] = () => [];

export const setKnownVersions = (reader: (song: SongResult) => UnifiedSong[]): void => {
    readKnown = reader;
};

export const knownVersionsOf = (song: SongResult): UnifiedSong[] => {
    try {
        return readKnown(song);
    } catch (error) {
        console.warn('[KnownVersions] could not be read', error);
        return [];
    }
};
