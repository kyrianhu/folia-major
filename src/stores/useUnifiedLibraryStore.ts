import { create } from 'zustand';
import type { SongNaming } from '../utils/sameSong';
import type { LibraryVersion } from '../utils/unifiedLibrary';

// src/stores/useUnifiedLibraryStore.ts
// 「我的音乐」总表此刻知道的东西：各来源读来的歌、查到的国区叫法、联网找到的别处版本，和各自进行到哪。
// 只由 services/unifiedLibrary 写；怎么并成一行在 utils/unifiedLibrary.ts。

export type UnifiedSourceState = {
    status: 'loading' | 'ready' | 'error';
    versions: readonly LibraryVersion[];
    liked: ReadonlySet<string>;
    /** 读完的时间；只有缓存的为 0。 */
    readAt: number;
    /** 读的是谁的、哪几张歌单：换了账号、多了歌单就不是同一份。 */
    stamp: string;
};

/** 一件在后台慢慢做的事：查国区名、去别的平台找。 */
export type UnifiedTask = { done: number; total: number };

type UnifiedLibraryState = {
    sources: Readonly<Record<string, UnifiedSourceState>>;
    /** 歌的身份 → 国区写法；查过没有的是 null。 */
    names: Readonly<Record<string, SongNaming | null>>;
    /** 歌的身份 → 别的平台上的同一首；找过没有的是空数组。 */
    found: Readonly<Record<string, readonly LibraryVersion[]>>;
    naming: UnifiedTask | null;
    matching: UnifiedTask | null;
    setSource: (source: string, state: UnifiedSourceState) => void;
    dropSources: (keep: ReadonlySet<string>) => void;
    addNames: (names: Readonly<Record<string, SongNaming | null>>) => void;
    addFound: (found: Readonly<Record<string, readonly LibraryVersion[]>>) => void;
    setTask: (task: 'naming' | 'matching', state: UnifiedTask | null) => void;
};

export const useUnifiedLibraryStore = create<UnifiedLibraryState>(set => ({
    sources: {},
    names: {},
    found: {},
    naming: null,
    matching: null,
    setSource: (source, state) => set(previous => ({ sources: { ...previous.sources, [source]: state } })),
    dropSources: keep => set(previous => {
        const entries = Object.entries(previous.sources);
        const kept = entries.filter(([source]) => keep.has(source));
        return kept.length === entries.length ? previous : { sources: Object.fromEntries(kept) };
    }),
    addNames: names => set(previous => ({ names: { ...previous.names, ...names } })),
    addFound: found => set(previous => ({ found: { ...previous.found, ...found } })),
    setTask: (task, state) => set(task === 'naming' ? { naming: state } : { matching: state }),
}));
