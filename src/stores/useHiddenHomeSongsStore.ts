import { create } from 'zustand';
import type { SongResult } from '../types';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import { getStoredString, setStoredString } from './storagePrimitives';

// src/stores/useHiddenHomeSongsStore.ts
// 从「主页」上拿走的歌：只是主页不再摆它（我的喜欢、最近播放、常听的歌），歌单和平台里都还在。
// 「我的音乐 → 来源与合并」里可以一次全部放回来。

export const HIDDEN_HOME_SONGS_STORAGE_KEY = 'hidden_home_songs_v1';

export type HiddenHomeSongEntry = {
    key: string;
    name: string;
    artist: string;
    hiddenAt: number;
};

type HiddenHomeSongMap = Readonly<Record<string, HiddenHomeSongEntry>>;

const readInitialHiddenSongs = (): HiddenHomeSongMap => {
    const raw = getStoredString(HIDDEN_HOME_SONGS_STORAGE_KEY, '');
    if (!raw) return {};
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        const next: Record<string, HiddenHomeSongEntry> = {};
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
        if (key in current) return;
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
        if (!(key in current)) return;
        const next = Object.fromEntries(Object.entries(current).filter(([id]) => id !== key));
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
    getPlaybackSongKey(song) in hidden
);
