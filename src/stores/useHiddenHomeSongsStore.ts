import { create } from 'zustand';
import type { SongResult } from '../types';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import { getStoredString, setStoredString } from './storagePrimitives';

// src/stores/useHiddenHomeSongsStore.ts
// 手机主页长按「从主页移除展示」的歌曲记录：仅隐藏主页展示（喜欢卡片 / 最近播放 / 常听 / 推荐合辑），
// 不删除歌单或平台原数据；用户随时可在「设置 → 主页与歌单」里一键恢复。

export const HIDDEN_HOME_SONGS_STORAGE_KEY = 'hidden_home_songs_v1';

export type HiddenHomeSongEntry = {
    key: string;
    name: string;
    artist: string;
    hiddenAt: number;
};

type HiddenHomeSongMap = Record<string, HiddenHomeSongEntry>;

const readInitialHiddenSongs = (): HiddenHomeSongMap => {
    const raw = getStoredString(HIDDEN_HOME_SONGS_STORAGE_KEY, '');
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') return {};
        const next: HiddenHomeSongMap = {};
        for (const [key, value] of Object.entries(parsed)) {
            if (!key || !value || typeof value !== 'object') continue;
            const entry = value as Partial<HiddenHomeSongEntry>;
            next[key] = {
                key,
                name: typeof entry.name === 'string' ? entry.name : '',
                artist: typeof entry.artist === 'string' ? entry.artist : '',
                hiddenAt: typeof entry.hiddenAt === 'number' ? entry.hiddenAt : 0,
            };
        }
        return next;
    } catch {
        return {};
    }
};

const persistHiddenSongs = (entries: HiddenHomeSongMap): void => {
    setStoredString(HIDDEN_HOME_SONGS_STORAGE_KEY, JSON.stringify(entries));
};

type HiddenHomeSongsState = {
    hidden: HiddenHomeSongMap;
    hideSong: (song: SongResult) => void;
    unhideSong: (key: string) => void;
    clearAll: () => void;
};

export const useHiddenHomeSongsStore = create<HiddenHomeSongsState>((set, get) => ({
    hidden: readInitialHiddenSongs(),
    hideSong: (song) => {
        const key = getPlaybackSongKey(song);
        if (!key) return;
        const current = get().hidden;
        if (current[key]) return;
        const next: HiddenHomeSongMap = {
            ...current,
            [key]: {
                key,
                name: song.name,
                artist: getSongArtistLabel(song),
                hiddenAt: Date.now(),
            },
        };
        persistHiddenSongs(next);
        set({ hidden: next });
    },
    unhideSong: (key) => {
        const current = get().hidden;
        if (!current[key]) return;
        const next = { ...current };
        delete next[key];
        persistHiddenSongs(next);
        set({ hidden: next });
    },
    clearAll: () => {
        if (Object.keys(get().hidden).length === 0) return;
        persistHiddenSongs({});
        set({ hidden: {} });
    },
}));

export const isSongHiddenOnHome = (hidden: HiddenHomeSongMap, song: SongResult): boolean => (
    Boolean(hidden[getPlaybackSongKey(song)])
);
