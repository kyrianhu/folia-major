// src/services/listening/recommend.ts
// 主页的推荐与总结：只看本机的收听记录和曲库，不联网。纯函数，输入记录、曲库、此刻，输出一份份歌单与统计。
//
// 打分照搬 MassDroid（https://github.com/sfortis/massdroid_native，MIT）的本地推荐引擎，只换了数据的来路：
// - 一首歌、一位歌手的「热度」用 ACT-R 的 BLL（base-level learning）：每次收听按距今的小时数 h 计 h^-1.5，
//   乘听完的比例（0.3 + 0.7 × 比例），同一段连续收听里的重复按 0.7 的次方递减，最后取对数
//   （PlayHistoryRepositoryImpl.computeWeightedBllScore / completionWeight）；
// - 跳过是负分，按 60 天半衰期淡去，攒到 -0.75 以下暂时不进推荐（TrackScoreDecay.kt）；
// - 歌手分数开方压扁、带权不放回抽样、同一歌手隔开几首再出现（MixEngine.kt 的 compressPreferenceScore、
//   weightedSampleArtists、interleaveByArtist / canEmitArtist）。
//
// MassDroid 的许可：
//   MIT License — Copyright (c) 2026 sfortis
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
//   documentation files (the "Software"), to deal in the Software without restriction, including without limitation
//   the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
//   to permit persons to whom the Software is furnished to do so, subject to the following conditions:
//   The above copyright notice and this permission notice shall be included in all copies or substantial portions
//   of the Software.
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
//   THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
//   CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
//   DEALINGS IN THE SOFTWARE.

/** 一次收听。 */
export type ListenPlay = {
    key: string;
    /** 开始播放的时刻（ms）。 */
    at: number;
    /** 实际听了多久（ms）。 */
    listenedMs: number;
    /** 这首歌多长（ms）；不知道时 0。 */
    durationMs: number;
};

/** 一首候选的歌：曲库里的，或者听过的。 */
export type ListenCandidate<Song> = {
    key: string;
    /** 同一首在别处的 key（曲库一行可能有几个平台的版本）：收听记录按任何一个都算到这一行。 */
    aliases?: readonly string[];
    song: Song;
    title: string;
    /** 第一位歌手的名字。 */
    artist: string;
    liked: boolean;
    /** 在曲库里的先后（越小越新加）；不在曲库里时 undefined。 */
    libraryIndex?: number;
};

export type ListenMix<Song> = {
    id: string;
    kind: 'daily' | 'artist' | 'rediscover' | 'recent-added' | 'shuffle';
    /** 歌手合辑的歌手名。 */
    artist?: string;
    songs: Song[];
};

export type ListenArtistStat<Song> = { name: string; plays: number; listenedMs: number; cover: Song };
export type ListenSongStat<Song> = { song: Song; plays: number };

export type ListenSummary<Song> = {
    /** 最近 7 天。 */
    weekListenedMs: number;
    weekPlays: number;
    weekSongs: number;
    /** 本月（日历月）。 */
    monthListenedMs: number;
    monthPlays: number;
    /** 连续有收听的天数（到今天或昨天为止）。 */
    streakDays: number;
    topSong: ListenSongStat<Song> | null;
    topArtist: ListenArtistStat<Song> | null;
};

export type ListenHome<Song> = {
    daily: ListenMix<Song> | null;
    artistMixes: ListenMix<Song>[];
    rediscover: ListenMix<Song> | null;
    recentlyAdded: ListenMix<Song> | null;
    shuffle: ListenMix<Song> | null;
    recentlyPlayed: Song[];
    topArtists: ListenArtistStat<Song>[];
    topSongs: ListenSongStat<Song>[];
    summary: ListenSummary<Song>;
    /** 有没有足够的收听记录来推荐（没有时界面换一句引导）。 */
    hasHistory: boolean;
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

// —— MassDroid 的常数 ——
const BLL_DECAY = -1.5;
const BLL_MIN_HOURS = 0.5;
const BLL_FLOOR = -100;
const SESSION_GAP_MS = 30 * 60 * 1000;
const SESSION_DECAY = 0.7;
const COMPLETION_FLOOR = 0.3;
const COMPLETION_RANGE = 0.7;
const TRACK_SCORE_HALF_LIFE_MS = 60 * DAY_MS;
const TRACK_SUPPRESSION_THRESHOLD = -0.75;
const SKIP_SIGNAL = -0.6;
const FAV_TRACK_BONUS = 0.2;
const FAV_ARTIST_BONUS = 0.8;
const TRACK_JITTER = 0.7;
const ARTIST_GAP = 3;

// —— 这里自己定的 ——
/** 听了这么久以上，或者过半，就算听过；不到 30% 且不到 30 秒算跳过；中间的不算。 */
const COUNTED_MS = 30_000;
const SKIP_RATIO = 0.3;
const DAILY_SIZE = 30;
const ARTIST_MIX_SIZE = 25;
const ROW_SIZE = 20;
const ARTIST_MIXES = 4;
/** 很久没听：上次是这么多天以前。 */
const REDISCOVER_AFTER_MS = 30 * DAY_MS;

export type PlayVerdict = 'listened' | 'skipped' | 'ignored';

/** 一次收听算听过、跳过，还是太短不算。 */
export const playVerdict = (play: Pick<ListenPlay, 'listenedMs' | 'durationMs'>): PlayVerdict => {
    const ratio = play.durationMs > 0 ? play.listenedMs / play.durationMs : 0;
    if (play.listenedMs >= COUNTED_MS || ratio >= 0.5) return 'listened';
    if (play.listenedMs >= 1_000 && ratio < SKIP_RATIO) return 'skipped';
    return 'ignored';
};

/** MassDroid completionWeight：听完的比例越高这次越算数。 */
export const completionWeight = (listenedMs: number, durationMs: number): number => {
    if (durationMs <= 0) return 1;
    const ratio = Math.min(listenedMs / durationMs, 1);
    return COMPLETION_FLOOR + COMPLETION_RANGE * ratio;
};

/** MassDroid computeWeightedBllScore：越近、越完整的收听分越高；一段连续收听里的重复递减。 */
export const weightedBllScore = (now: number, plays: readonly { at: number; weight: number }[]): number => {
    const sorted = [...plays].sort((left, right) => left.at - right.at);
    let sessionCount = 0;
    let previous = 0;
    let sum = 0;
    for (const { at, weight } of sorted) {
        if (previous > 0 && at - previous < SESSION_GAP_MS) sessionCount += 1;
        else sessionCount = 0;
        previous = at;
        const hoursAgo = Math.max((now - at) / HOUR_MS, BLL_MIN_HOURS);
        sum += hoursAgo ** BLL_DECAY * weight * SESSION_DECAY ** sessionCount;
    }
    return sum > 0 ? Math.log(sum) : BLL_FLOOR;
};

/** MassDroid effectiveTrackScore：一个信号按 60 天半衰期向 0 淡去。 */
export const fadedSignal = (value: number, at: number, now: number): number => (
    value === 0 ? 0 : value * 0.5 ** (Math.max(0, now - at) / TRACK_SCORE_HALF_LIFE_MS)
);

/** MassDroid compressPreferenceScore：开方压扁，免得一位歌手独占。 */
export const compressScore = (raw: number): number => (raw === 0 ? 0 : Math.sign(raw) * Math.sqrt(Math.abs(raw)));

/** 按种子出的伪随机数（mulberry32）：同一天的「每日推荐」不随刷新变。 */
export const seededRandom = (seed: number): (() => number) => {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
    };
};

/** MassDroid weightedSampleArtists：按分数带权、不放回地抽 limit 个。 */
export const weightedSample = <T>(candidates: readonly T[], scoreOf: (item: T) => number, limit: number, random: () => number): T[] => {
    const pool = [...candidates];
    const result: T[] = [];
    while (pool.length > 0 && result.length < limit) {
        const minScore = Math.min(...pool.map(scoreOf));
        const weights = pool.map(item => Math.max(scoreOf(item) - minScore + 0.35, 0.08));
        const total = weights.reduce((sum, weight) => sum + weight, 0);
        let pick = random() * total;
        let index = pool.length - 1;
        for (let candidate = 0; candidate < pool.length; candidate += 1) {
            pick -= weights[candidate];
            if (pick <= 0) {
                index = candidate;
                break;
            }
        }
        result.push(pool.splice(index, 1)[0]);
    }
    return result;
};

/**
 * MassDroid interleaveByArtist：每位歌手一摞（摞里按分数排好），轮流出，出过的少的先出；同一位歌手在最近
 * gap 首里出现过就先让别人（实在没人可让时才破例）。
 */
export const interleaveByArtist = <T>(items: readonly T[], artistOf: (item: T) => string, limit: number, gap = ARTIST_GAP): T[] => {
    const buckets = new Map<string, T[]>();
    for (const item of items) {
        const artist = artistOf(item);
        const bucket = buckets.get(artist);
        if (bucket) bucket.push(item);
        else buckets.set(artist, [item]);
    }
    const order = [...buckets.keys()];
    const emitted: string[] = [];
    const counts = new Map<string, number>();
    const result: T[] = [];
    while (buckets.size > 0 && result.length < limit) {
        const keys = order.filter(key => buckets.has(key))
            .sort((left, right) => (counts.get(left) ?? 0) - (counts.get(right) ?? 0));
        const recent = new Set(emitted.slice(-gap));
        const key = keys.find(candidate => !recent.has(candidate)) ?? keys[0];
        const bucket = buckets.get(key);
        if (!bucket) break;
        const next = bucket.shift();
        if (next !== undefined) {
            result.push(next);
            emitted.push(key);
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        if (bucket.length === 0) buckets.delete(key);
    }
    return result;
};

/** 歌手名规整成比较用的键：不分大小写、去掉空白。 */
export const artistKeyOf = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

const dayIndex = (time: number): number => {
    const date = new Date(time);
    return Math.floor((time - date.getTimezoneOffset() * 60_000) / DAY_MS);
};

type TrackStats = {
    key: string;
    listens: { at: number; weight: number }[];
    plays: number;
    listenedMs: number;
    lastAt: number;
    skip: number;
};

/** 把收听记录、曲库算成主页要的所有东西。 */
export const buildListenHome = <Song>(
    plays: readonly ListenPlay[],
    candidates: readonly ListenCandidate<Song>[],
    now: number,
): ListenHome<Song> => {
    // 曲库里的每一行，和它所有版本的 key。
    const byKey = new Map<string, ListenCandidate<Song>>();
    for (const candidate of candidates) {
        if (!byKey.has(candidate.key)) byKey.set(candidate.key, candidate);
        for (const alias of candidate.aliases ?? []) if (!byKey.has(alias)) byKey.set(alias, candidate);
    }

    // —— 每首歌的统计 ——
    const tracks = new Map<string, TrackStats>();
    const sortedPlays = [...plays].sort((left, right) => right.at - left.at);
    for (const play of sortedPlays) {
        const candidate = byKey.get(play.key);
        if (!candidate) continue;
        const verdict = playVerdict(play);
        if (verdict === 'ignored') continue;
        let stats = tracks.get(candidate.key);
        if (!stats) {
            stats = { key: candidate.key, listens: [], plays: 0, listenedMs: 0, lastAt: 0, skip: 0 };
            tracks.set(candidate.key, stats);
        }
        if (verdict === 'listened') {
            stats.listens.push({ at: play.at, weight: completionWeight(play.listenedMs, play.durationMs) });
            stats.plays += 1;
            stats.listenedMs += play.listenedMs;
            stats.lastAt = Math.max(stats.lastAt, play.at);
        } else {
            stats.skip += fadedSignal(SKIP_SIGNAL, play.at, now);
        }
    }
    const candidateOf = (key: string) => byKey.get(key);
    const trackScore = new Map<string, number>();
    for (const stats of tracks.values()) {
        if (stats.listens.length > 0) trackScore.set(stats.key, weightedBllScore(now, stats.listens));
    }
    const suppressed = (key: string) => (tracks.get(key)?.skip ?? 0) < TRACK_SUPPRESSION_THRESHOLD;

    // —— 每位歌手的统计 ——
    const artistListens = new Map<string, { at: number; weight: number }[]>();
    const artistName = new Map<string, string>();
    for (const stats of tracks.values()) {
        const candidate = candidateOf(stats.key);
        if (!candidate || !candidate.artist) continue;
        const key = artistKeyOf(candidate.artist);
        artistName.set(key, artistName.get(key) ?? candidate.artist);
        const list = artistListens.get(key) ?? [];
        list.push(...stats.listens);
        artistListens.set(key, list);
    }
    const artistScore = new Map<string, number>();
    for (const [key, listens] of artistListens) {
        if (listens.length > 0) artistScore.set(key, weightedBllScore(now, listens));
    }
    // BLL 是对数，可能是负的；平移到从 0 起再开方，最高的歌手不会压过收藏的加分太多。
    const minArtist = Math.min(0, ...artistScore.values());
    const artistPreference = (key: string) => compressScore((artistScore.get(key) ?? minArtist) - minArtist);
    const likedArtists = new Set(candidates.filter(candidate => candidate.liked && candidate.artist).map(candidate => artistKeyOf(candidate.artist)));

    const uniqueCandidates = [...new Map(candidates.map(candidate => [candidate.key, candidate])).values()];
    const hasHistory = tracks.size > 0;
    const random = seededRandom(dayIndex(now));

    // 一首歌在推荐里的分：它自己的热度（压扁后）+ 歌手偏好 + 收藏 + 一点抖动（每天不一样）。
    const minTrack = Math.min(0, ...trackScore.values());
    const scoreOf = (candidate: ListenCandidate<Song>): number => {
        const artist = artistKeyOf(candidate.artist);
        const own = trackScore.has(candidate.key) ? compressScore((trackScore.get(candidate.key) ?? 0) - minTrack) : 0;
        return own
            + artistPreference(artist)
            + (likedArtists.has(artist) ? FAV_ARTIST_BONUS : 0)
            + (candidate.liked ? FAV_TRACK_BONUS : 0)
            + random() * TRACK_JITTER;
    };

    // —— 每日推荐 ——
    let daily: ListenMix<Song> | null = null;
    const usable = uniqueCandidates.filter(candidate => !suppressed(candidate.key));
    if (usable.length > 0) {
        const scored = usable.map(candidate => ({ candidate, score: scoreOf(candidate) }));
        // 歌手先抽（有偏好的多抽到），再每位歌手取分最高的几首，最后按歌手隔开。
        const artists = [...new Set(scored.map(entry => artistKeyOf(entry.candidate.artist)))];
        const bestOfArtist = new Map<string, number>();
        for (const entry of scored) {
            const key = artistKeyOf(entry.candidate.artist);
            bestOfArtist.set(key, Math.max(bestOfArtist.get(key) ?? -Infinity, entry.score));
        }
        const pickedArtists = weightedSample(artists, key => bestOfArtist.get(key) ?? 0, 18, random);
        const pickedSet = new Set(pickedArtists);
        const perArtist = Math.max(2, Math.ceil(DAILY_SIZE / Math.max(1, pickedArtists.length)));
        const pool = scored
            .filter(entry => pickedSet.has(artistKeyOf(entry.candidate.artist)))
            .sort((left, right) => right.score - left.score);
        const taken = new Map<string, number>();
        const limited = pool.filter(entry => {
            const key = artistKeyOf(entry.candidate.artist);
            const count = taken.get(key) ?? 0;
            if (count >= perArtist) return false;
            taken.set(key, count + 1);
            return true;
        });
        const mixed = interleaveByArtist(limited, entry => artistKeyOf(entry.candidate.artist), DAILY_SIZE);
        if (mixed.length > 0) daily = { id: 'daily', kind: 'daily', songs: mixed.map(entry => entry.candidate.song) };
    }

    // —— 常听歌手与他们的合辑 ——
    const monthAgo = now - 30 * DAY_MS;
    const artistStats = new Map<string, { plays: number; listenedMs: number; best: { key: string; plays: number } }>();
    for (const play of sortedPlays) {
        if (play.at < monthAgo || playVerdict(play) !== 'listened') continue;
        const candidate = candidateOf(play.key);
        if (!candidate?.artist) continue;
        const key = artistKeyOf(candidate.artist);
        const stats = artistStats.get(key) ?? { plays: 0, listenedMs: 0, best: { key: candidate.key, plays: 0 } };
        stats.plays += 1;
        stats.listenedMs += play.listenedMs;
        const songPlays = tracks.get(candidate.key)?.plays ?? 0;
        if (songPlays > stats.best.plays) stats.best = { key: candidate.key, plays: songPlays };
        artistStats.set(key, stats);
    }
    const rankedArtists = [...artistStats.entries()]
        .sort((left, right) => (artistScore.get(right[0]) ?? BLL_FLOOR) - (artistScore.get(left[0]) ?? BLL_FLOOR) || right[1].plays - left[1].plays);
    const topArtists: ListenArtistStat<Song>[] = rankedArtists.flatMap(([key, stats]) => {
        const cover = candidateOf(stats.best.key)?.song;
        return cover ? [{ name: artistName.get(key) ?? key, plays: stats.plays, listenedMs: stats.listenedMs, cover }] : [];
    }).slice(0, 10);
    const artistMixes: ListenMix<Song>[] = rankedArtists.slice(0, ARTIST_MIXES).flatMap(([key]) => {
        const songs = usable
            .filter(candidate => artistKeyOf(candidate.artist) === key)
            .map(candidate => ({ candidate, score: scoreOf(candidate) }))
            .sort((left, right) => right.score - left.score)
            .slice(0, ARTIST_MIX_SIZE)
            .map(entry => entry.candidate.song);
        return songs.length >= 3 ? [{ id: `artist:${key}`, kind: 'artist' as const, artist: artistName.get(key) ?? key, songs }] : [];
    });

    // —— 最近播放（去重） ——
    const seen = new Set<string>();
    const recentlyPlayed: Song[] = [];
    for (const play of sortedPlays) {
        if (recentlyPlayed.length >= ROW_SIZE) break;
        if (playVerdict(play) === 'ignored') continue;
        const candidate = candidateOf(play.key);
        if (!candidate || seen.has(candidate.key)) continue;
        seen.add(candidate.key);
        recentlyPlayed.push(candidate.song);
    }

    // —— 很久没听：以前常听（或收藏了）、最近一个月没听的 ——
    const rediscoverSongs = uniqueCandidates
        .filter(candidate => !suppressed(candidate.key))
        .map(candidate => ({ candidate, stats: tracks.get(candidate.key) }))
        .filter(({ candidate, stats }) => (stats ? stats.plays >= 2 && now - stats.lastAt > REDISCOVER_AFTER_MS : candidate.liked && hasHistory))
        .sort((left, right) => (right.stats?.plays ?? 0) - (left.stats?.plays ?? 0) || random() - 0.5)
        .slice(0, ROW_SIZE)
        .map(({ candidate }) => candidate.song);
    const rediscover = rediscoverSongs.length >= 3 ? { id: 'rediscover', kind: 'rediscover' as const, songs: rediscoverSongs } : null;

    // —— 最近加进曲库的 ——
    const added = uniqueCandidates
        .filter(candidate => candidate.libraryIndex !== undefined)
        .sort((left, right) => (left.libraryIndex ?? 0) - (right.libraryIndex ?? 0))
        .slice(0, ROW_SIZE)
        .map(candidate => candidate.song);
    const recentlyAdded = added.length > 0 ? { id: 'recent-added', kind: 'recent-added' as const, songs: added } : null;

    // —— 随便听听：没有记录时的每日推荐替身，按天打乱曲库 ——
    const shuffled = interleaveByArtist(
        [...usable].map(candidate => ({ candidate, order: random() })).sort((left, right) => left.order - right.order),
        entry => artistKeyOf(entry.candidate.artist),
        DAILY_SIZE,
    ).map(entry => entry.candidate.song);
    const shuffle = shuffled.length > 0 ? { id: 'shuffle', kind: 'shuffle' as const, songs: shuffled } : null;

    // —— 常听的歌 ——
    const topSongs: ListenSongStat<Song>[] = [...tracks.values()]
        .filter(stats => stats.plays > 0 && stats.lastAt >= monthAgo)
        .sort((left, right) => right.plays - left.plays || right.lastAt - left.lastAt)
        .slice(0, ROW_SIZE)
        .flatMap(stats => {
            const song = candidateOf(stats.key)?.song;
            return song ? [{ song, plays: stats.plays }] : [];
        });

    return {
        daily: hasHistory ? daily : null,
        artistMixes,
        rediscover,
        recentlyAdded,
        shuffle,
        recentlyPlayed,
        topArtists,
        topSongs,
        summary: summarize(sortedPlays, candidateOf, now),
        hasHistory,
    };
};

/** 这一周、这个月听了多少，连续几天，最常听的歌和歌手。 */
const summarize = <Song>(
    plays: readonly ListenPlay[],
    candidateOf: (key: string) => ListenCandidate<Song> | undefined,
    now: number,
): ListenSummary<Song> => {
    const weekAgo = now - 7 * DAY_MS;
    const today = new Date(now);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
    let weekListenedMs = 0;
    let weekPlays = 0;
    let monthListenedMs = 0;
    let monthPlays = 0;
    const weekSongs = new Map<string, number>();
    const weekArtists = new Map<string, { name: string; plays: number; listenedMs: number; cover: Song }>();
    const days = new Set<number>();
    for (const play of plays) {
        if (playVerdict(play) !== 'listened') continue;
        days.add(dayIndex(play.at));
        const candidate = candidateOf(play.key);
        if (play.at >= monthStart) {
            monthListenedMs += play.listenedMs;
            monthPlays += 1;
        }
        if (play.at < weekAgo) continue;
        weekListenedMs += play.listenedMs;
        weekPlays += 1;
        if (!candidate) continue;
        weekSongs.set(candidate.key, (weekSongs.get(candidate.key) ?? 0) + 1);
        if (candidate.artist) {
            const key = artistKeyOf(candidate.artist);
            const stats = weekArtists.get(key) ?? { name: candidate.artist, plays: 0, listenedMs: 0, cover: candidate.song };
            stats.plays += 1;
            stats.listenedMs += play.listenedMs;
            weekArtists.set(key, stats);
        }
    }
    let streakDays = 0;
    let day = dayIndex(now);
    if (!days.has(day)) day -= 1;
    while (days.has(day)) {
        streakDays += 1;
        day -= 1;
    }
    const topSongEntry = [...weekSongs.entries()].sort((left, right) => right[1] - left[1]).at(0);
    const topSongCandidate = topSongEntry ? candidateOf(topSongEntry[0]) : undefined;
    const topArtist = [...weekArtists.values()].sort((left, right) => right.plays - left.plays || right.listenedMs - left.listenedMs)[0] ?? null;
    return {
        weekListenedMs,
        weekPlays,
        weekSongs: weekSongs.size,
        monthListenedMs,
        monthPlays,
        streakDays,
        topSong: topSongEntry && topSongCandidate ? { song: topSongCandidate.song, plays: topSongEntry[1] } : null,
        topArtist,
    };
};
