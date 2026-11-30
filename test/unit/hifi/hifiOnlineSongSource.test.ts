import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SongResult } from '@/types';

// test/unit/hifi/hifiOnlineSongSource.test.ts
// loadOnlineSongHifiSource（components/app/playback/source/songAudioSource.ts）：在线歌曲取到的音频怎么交给 mpv。http 地址原样带上，
// 媒体缓存里的那份读成文件，试听片段和只有窗口打得开的地址不走 HiFi；地址放久了再取一次。平台和网络都是假的。

const env = vi.hoisted(() => ({ next: null as unknown }));
vi.mock('@/services/onlinePlayback', () => ({ loadOnlineSongAudioSource: async () => env.next }));
vi.mock('@/services/onlineMusic/omni', () => ({ omni: { canPlayExternally: () => false } }));

const { loadOnlineSongHifiSource } = await import('@/components/app/playback/source/songAudioSource');
const song = { id: 'a/1', name: 'X', sourceRef: { kind: 'online', providerId: 'p', mediaId: 'a/1' } } as unknown as SongResult;
const load = (audio: Record<string, unknown>) => loadOnlineSongHifiSource(
    song, { kind: 'ok', fetchedAt: 5, ...audio } as Parameters<typeof loadOnlineSongHifiSource>[1], 'hires' as never,
);

describe('loadOnlineSongHifiSource', () => {
    beforeEach(() => { env.next = null; });
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it('takes an http address, named by the song and the suffix, never by the address', async () => {
        expect(await load({ audioSrc: 'https://cdn.test/secret/x.FLAC?sign=1' })).toMatchObject({
            kind: 'remote', url: 'https://cdn.test/secret/x.FLAC?sign=1', file: null, fileName: 'a_1.flac', fetchedAt: 5,
        });
        expect(await load({ audioSrc: 'https://cdn.test/x?y=.flac' })).toMatchObject({ fileName: 'a_1' });
    });

    it('reads the media cache copy as a file', async () => {
        const file = new Blob(['abc'], { type: 'audio/x-flac' });
        vi.stubGlobal('fetch', async () => ({ blob: async () => file }));
        expect(await load({ audioSrc: 'blob:x', blobUrl: 'blob:x', fetchedAt: null })).toEqual({
            kind: 'remote', url: null, file, fileName: 'a_1.flac', fetchedAt: null,
        });
    });

    it('leaves a preview clip and an address only the window can open to the web engine', async () => {
        expect(await load({ audioSrc: 'https://cdn.test/x.mp3', preview: true })).toBeNull();
        expect(await load({ audioSrc: 'data:audio/mp3;base64,AA' })).toBeNull();
    });

    it('asks again for an address, and keeps the old one where none, a copy or a clip is answered', async () => {
        const source = await load({ audioSrc: 'https://cdn.test/x.mp3' });
        env.next = { kind: 'ok', audioSrc: 'https://cdn.test/y.mp3' };
        expect(await source!.refresh!()).toMatchObject({ url: 'https://cdn.test/y.mp3' });
        env.next = { kind: 'ok', audioSrc: 'https://cdn.test/y.mp3', preview: true };
        expect(await source!.refresh!()).toBeNull();
        env.next = { kind: 'unavailable', failure: {} };
        expect(await source!.refresh!()).toBeNull();
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        env.next = { kind: 'ok', audioSrc: 'blob:z', blobUrl: 'blob:z' };
        expect(await source!.refresh!()).toBeNull();
        expect(revoke).toHaveBeenCalledWith('blob:z');
    });
});
