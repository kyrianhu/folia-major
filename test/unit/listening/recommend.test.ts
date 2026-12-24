import { describe, expect, it } from 'vitest';
import {
    buildListenHome, completionWeight, fadedSignal, interleaveByArtist, playVerdict, seededRandom, weightedBllScore,
    type ListenCandidate, type ListenPlay,
} from '@/services/listening/recommend';

// test/unit/listening/recommend.test.ts
// 主页推荐的打分（照搬 MassDroid 的本地引擎）：BLL 越近越高、跳过淡去、同一歌手隔开、每日推荐一天之内不变。

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 5, 12);

const song = (key: string, artist: string, extra: Partial<ListenCandidate<string>> = {}): ListenCandidate<string> => ({
    key, song: key, title: key, artist, liked: false, ...extra,
});
const play = (key: string, hoursAgo: number, listenedMs = 200_000, durationMs = 200_000): ListenPlay => ({
    key, at: NOW - hoursAgo * HOUR, listenedMs, durationMs,
});

describe('scoring pieces', () => {
    it('weighs recent plays above old ones', () => {
        expect(weightedBllScore(NOW, [{ at: NOW - HOUR, weight: 1 }]))
            .toBeGreaterThan(weightedBllScore(NOW, [{ at: NOW - 100 * HOUR, weight: 1 }]));
    });

    it('counts a full listen more than a partial one', () => {
        expect(completionWeight(200_000, 200_000)).toBeCloseTo(1);
        expect(completionWeight(0, 200_000)).toBeCloseTo(0.3);
    });

    it('fades a skip to half after sixty days', () => {
        expect(fadedSignal(-0.6, NOW - 60 * DAY, NOW)).toBeCloseTo(-0.3);
    });

    it('tells listens, skips and noise apart', () => {
        expect(playVerdict({ listenedMs: 40_000, durationMs: 300_000 })).toBe('listened');
        expect(playVerdict({ listenedMs: 5_000, durationMs: 300_000 })).toBe('skipped');
        expect(playVerdict({ listenedMs: 500, durationMs: 300_000 })).toBe('ignored');
    });

    it('keeps the same artist apart when it can', () => {
        const items = ['a1', 'a2', 'a3', 'b1', 'c1', 'd1'];
        const mixed = interleaveByArtist(items, item => item[0], 6, 3);
        expect(mixed.slice(0, 4).filter(item => item.startsWith('a'))).toHaveLength(1);
    });

    it('repeats the same numbers for the same seed', () => {
        const first = seededRandom(42);
        const second = seededRandom(42);
        expect([first(), first(), first()]).toEqual([second(), second(), second()]);
    });
});

describe('buildListenHome', () => {
    const library = [
        song('s1', 'Alpha', { libraryIndex: 0 }), song('s2', 'Alpha', { libraryIndex: 1 }), song('s3', 'Alpha', { libraryIndex: 2 }),
        song('s4', 'Beta', { libraryIndex: 3 }), song('s5', 'Gamma', { libraryIndex: 4, liked: true }), song('s6', 'Delta', { libraryIndex: 5 }),
    ];

    it('has no daily mix and no history without plays, but still shuffles the library', () => {
        const home = buildListenHome([], library, NOW);
        expect(home.hasHistory).toBe(false);
        expect(home.daily).toBeNull();
        expect(home.shuffle?.songs).toHaveLength(6);
        expect(home.recentlyAdded?.songs[0]).toBe('s1');
    });

    it('ranks the artist listened to most first and builds a mix for it', () => {
        const plays = [play('s1', 1), play('s2', 2), play('s3', 3), play('s4', 50)];
        const home = buildListenHome(plays, library, NOW);
        expect(home.topArtists[0].name).toBe('Alpha');
        expect(home.artistMixes[0].artist).toBe('Alpha');
        expect(home.recentlyPlayed.slice(0, 3)).toEqual(['s1', 's2', 's3']);
        expect(home.daily?.songs.length).toBeGreaterThan(0);
    });

    it('counts plays under another version of the same row', () => {
        const merged = [song('row1', 'Alpha', { aliases: ['online:qq:1', 'online:netease:9'] })];
        const home = buildListenHome([play('online:netease:9', 1)], merged, NOW);
        expect(home.recentlyPlayed).toEqual(['row1']);
    });

    it('keeps a song skipped twice today out of the daily mix', () => {
        const plays = [play('s1', 1), play('s4', 0.2, 5_000), play('s4', 0.1, 4_000)];
        const home = buildListenHome(plays, library, NOW);
        expect(home.daily?.songs).not.toContain('s4');
    });

    it('gives the same daily mix twice in one day', () => {
        const plays = [play('s1', 1), play('s5', 2), play('s6', 3)];
        expect(buildListenHome(plays, library, NOW).daily?.songs).toEqual(buildListenHome(plays, library, NOW + HOUR).daily?.songs);
    });

    it('sums the last week', () => {
        const plays = [play('s1', 1), play('s1', 30), play('s4', 24 * 8)];
        const home = buildListenHome(plays, library, NOW);
        expect(home.summary.weekPlays).toBe(2);
        expect(home.summary.topSong?.song).toBe('s1');
        expect(home.summary.streakDays).toBeGreaterThanOrEqual(1);
    });
});
