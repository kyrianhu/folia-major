import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnifiedSong } from '@/types';

// test/unit/onlineMusic/sameSongElsewhere.test.ts
// findSameSongElsewhere：在别的音源里找同一首。自己的平台不问；歌名、歌手、时长都对得上、现在真能放的才算；
// 按音源的顺序取；哪个出错、到时限只算它没有；云盘歌和歌以外的条目不找。

vi.mock('@/services/onlineMusic/omni', () => ({ omni: {} }));
vi.mock('@/services/onlineMusic/crossSource', () => ({ participants: () => ({ ready: [], skipped: [] }) }));
vi.mock('@/stores/useAudioSettingsStore', () => ({ useAudioSettingsStore: { getState: () => ({}) } }));
const { findSameSongElsewhere } = await import('@/services/onlineMusic/sameSongElsewhere');

const song = (providerId: string, overrides: Partial<UnifiedSong> = {}): UnifiedSong => ({
    id: `${providerId}-1`, name: '晴天', artists: [{ id: '1', name: '周杰伦' }], album: { id: '', name: '' }, durationMs: 269_000,
    sourceRef: { kind: 'online', providerId, mediaId: `${providerId}-1` }, ...overrides,
}) as UnifiedSong;

const deps = (found: Record<string, UnifiedSong[] | Error | 'never'>, canPlay: (song: UnifiedSong) => Promise<boolean> = async () => true) => ({
    sources: () => Object.keys(found),
    search: vi.fn(async (sourceId: string) => {
        const answer = found[sourceId];
        if (answer === 'never') return new Promise<never>(() => {});
        if (answer instanceof Error) throw answer;
        return answer;
    }),
    canPlay: vi.fn(canPlay),
    timeoutMs: 20,
});

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('findSameSongElsewhere', () => {
    it('asks the other sources by title and artist, never the song\'s own', async () => {
        const d = deps({ a: [song('a')], b: [song('b')] });
        expect((await findSameSongElsewhere(song('a'), d))?.id).toBe('b-1');
        expect(d.search.mock.calls).toEqual([['b', '晴天 周杰伦']]);
    });

    it('takes only a song whose title, artist and known length agree', async () => {
        for (const other of [{ name: '晴天 (Live)' }, { artists: [{ id: '2', name: '别人' }] }, { durationMs: 200_000 }, { durationMs: 0 }]) {
            expect(await findSameSongElsewhere(song('a'), deps({ b: [song('b', other)] }))).toBeNull();
        }
    });

    it('takes the first source in order, passing over one that cannot play it, throws or does not answer in time', async () => {
        const d = deps({ b: [song('b')], c: new Error('down'), d: 'never', e: [song('e')], f: [song('f')] }, async s => s.id !== 'b-1');
        expect((await findSameSongElsewhere(song('a'), d))?.id).toBe('e-1');
    });

    it('does not look for a cloud copy, an item that is no song, or one of no known length', async () => {
        const d = deps({ b: [song('b')] });
        const cloud = song('a', { sourceRef: { kind: 'online', providerId: 'a', mediaId: '1', variant: 'cloud' } });
        expect(await findSameSongElsewhere(cloud, d)).toBeNull();
        expect(await findSameSongElsewhere(song('a', { itemKind: 'episode' as never }), d)).toBeNull();
        expect(await findSameSongElsewhere(song('a', { durationMs: 0 }), d)).toBeNull();
        expect(d.search).not.toHaveBeenCalled();
    });
});
