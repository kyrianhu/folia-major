import type { SongResult, UnifiedSong } from '../../types';
import { isSameSearchSong } from '../../utils/aggregateSearch';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import { useOnlineProviderAccountStore } from '../../stores/useOnlineProviderAccountStore';
import { getOnlineProviderIdForSong, getPlaybackSourceRef } from '../../utils/appPlaybackGuards';
import { participants } from './crossSource';
import { knownVersionsOf } from './knownVersions';
import { omni } from './omni';
import { isSongUnavailable } from './songAvailability';

// src/services/onlineMusic/sameSongElsewhere.ts
// 这首歌在它自己的平台上放不了：在别的、现在就能用的音源里找同一首。哪些音源算，按跨音源搜索的同一条规则（crossSource）。
// 只认歌名、歌手、时长都对得上的（时长两边都要知道）：拿不准就当没有，宁可跳过，也不放成另一首。

/** 一个音源最多等这么久；慢的不拖住别的。 */
export const ELSEWHERE_TIMEOUT_MS = 6000;
const SEARCH_LIMIT = 20;

type ElsewhereDeps = {
    sources: () => readonly string[];
    search: (sourceId: string, query: string) => Promise<readonly UnifiedSong[]>;
    /** 现在真能整首放出来：有地址且不是试听；由平台自己的播放器放的，看那边登没登录。 */
    canPlay: (song: UnifiedSong) => Promise<boolean>;
    /** 已经认定的同一首（总表里的），按该先放哪一处排好。 */
    known: (song: SongResult) => readonly UnifiedSong[];
    timeoutMs: number;
};

const defaultDeps: ElsewhereDeps = {
    sources: () => participants('search').ready,
    search: async (sourceId, query) => (
        await omni.searchProviderSongs(sourceId, query, { limit: SEARCH_LIMIT, offset: 0 })
    ).items,
    canPlay: async (song) => {
        if (isSongUnavailable(song) || !omni.canPlaySong(song)) return false;
        const providerId = getOnlineProviderIdForSong(song);
        if (omni.canPlayExternally(song)) {
            return Object.entries(useOnlineProviderAccountStore.getState().accounts)
                .some(([id, account]) => id === providerId && account.status === 'authenticated');
        }
        const audio = await omni.getAudioSource(song, useAudioSettingsStore.getState().audioQuality);
        return Boolean(audio?.url) && !audio?.preview;
    },
    known: knownVersionsOf,
    timeoutMs: ELSEWHERE_TIMEOUT_MS,
};

const within = <T>(work: Promise<T>, ms: number): Promise<T> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
});

/** 云盘歌、歌以外的条目（播客、有声书）不找：它们在别处没有“同一首”。 */
const canBeElsewhere = (song: SongResult): boolean => {
    const ref = getPlaybackSourceRef(song);
    return ref.kind === 'online' && !ref.variant && !song.itemKind && song.durationMs > 0 && song.artists.length > 0;
};

/**
 * 别的音源里的同一首，按音源的顺序取第一个找到的；一个都没有时为 null。各音源同时问，哪个出错、到了时限或放不了只算它没有。
 */
export const findSameSongElsewhere = async (song: SongResult, overrides: Partial<ElsewhereDeps> = {}): Promise<UnifiedSong | null> => {
    const deps = { ...defaultDeps, ...overrides };
    const ref = getPlaybackSourceRef(song);
    if (ref.kind !== 'online') return null;
    for (const version of deps.known(song)) {
        // 本地和自己服务器上的不必问谁。
        if (getPlaybackSourceRef(version).kind !== 'online') return version;
        const playable = await within(deps.canPlay(version), deps.timeoutMs).catch(() => false);
        if (playable) return version;
    }
    if (!canBeElsewhere(song)) return null;
    const query = `${song.name} ${song.artists[0].name}`.trim();
    const asked = deps.sources().filter(sourceId => sourceId !== ref.providerId);
    const answers = await Promise.all(asked.map(async (sourceId) => {
        try {
            const found = await within(deps.search(sourceId, query), deps.timeoutMs);
            const same = found.find(candidate => candidate.durationMs > 0 && isSameSearchSong(song, candidate));
            return same && await within(deps.canPlay(same), deps.timeoutMs) ? same : null;
        } catch (error) {
            console.warn('[SameSong] a source could not be asked', sourceId, error instanceof Error ? error.message : 'unknown');
            return null;
        }
    }));
    return answers.find(answer => answer !== null) ?? null;
};
