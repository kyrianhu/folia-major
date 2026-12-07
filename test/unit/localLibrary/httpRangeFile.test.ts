import { describe, expect, it } from 'vitest';
import { parseBlob } from 'music-metadata';
import { createCachedRangeReader, RangeFile } from '../../../src/utils/httpRangeFile';

// test/unit/localLibrary/httpRangeFile.test.ts
// 安卓导入读标签：按字节区间取数据的假 File 交给 music-metadata，结果要与整首 Blob 一样，而且只取了很少的字节。

const ascii = (text: string) => Array.from(text, char => char.charCodeAt(0));
const u32 = (value: number) => [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
const u16 = (value: number) => [value & 0xff, (value >>> 8) & 0xff];

/** 一个 WAV：fmt、很长的 data，标签（LIST INFO）在文件尾部——解析器得跳到最后去读。 */
const buildWav = (dataBytes: number): Uint8Array<ArrayBuffer> => {
    const fmt = [...ascii('fmt '), ...u32(16), ...u16(1), ...u16(2), ...u32(44100), ...u32(44100 * 4), ...u16(4), ...u16(16)];
    const infoEntry = (id: string, text: string) => {
        const body = [...ascii(text), 0];
        if (body.length % 2) body.push(0);
        return [...ascii(id), ...u32(body.length), ...body];
    };
    const info = [...ascii('INFO'), ...infoEntry('INAM', 'Range Title'), ...infoEntry('IART', 'Range Artist')];
    const list = [...ascii('LIST'), ...u32(info.length), ...info];
    const dataHeader = [...ascii('data'), ...u32(dataBytes)];
    const body = 4 + fmt.length + dataHeader.length + dataBytes + list.length;
    const bytes = new Uint8Array(8 + body);
    bytes.set([...ascii('RIFF'), ...u32(body), ...ascii('WAVE'), ...fmt, ...dataHeader], 0);
    bytes.set(list, 8 + 4 + fmt.length + dataHeader.length + dataBytes);
    return bytes;
};

describe('RangeFile', () => {
    it('parses the same tags as the whole file while fetching only a few ranges', async () => {
        const wav = buildWav(4 * 1024 * 1024);
        let fetchedBytes = 0;
        let requests = 0;
        const read = createCachedRangeReader(async (start, end) => {
            requests += 1;
            fetchedBytes += end - start;
            return wav.slice(start, end);
        }, wav.length);
        const file = new RangeFile(read, wav.length, 'audio/wav', 'song.wav');

        const fromRanges = await parseBlob(file as unknown as Blob, { skipCovers: true });
        const fromWhole = await parseBlob(new Blob([wav], { type: 'audio/wav' }), { skipCovers: true });

        expect(fromRanges.common.title).toBe('Range Title');
        expect(fromRanges.common.artist).toBe('Range Artist');
        expect(fromRanges.common.title).toBe(fromWhole.common.title);
        expect(fromRanges.format.duration).toBeCloseTo(fromWhole.format.duration ?? 0, 6);
        expect(fetchedBytes).toBeLessThan(wav.length / 4);
        expect(requests).toBeLessThan(10);
    });

    it('slices like a Blob (negative indices, clamping, nested offsets)', async () => {
        const bytes = Uint8Array.from({ length: 100 }, (_, index) => index);
        const file = new RangeFile(createCachedRangeReader(async (start, end) => bytes.slice(start, end), 100, 16), 100, 'audio/x', 'a');
        expect(new Uint8Array(await file.slice(10, 20).arrayBuffer())).toEqual(bytes.slice(10, 20));
        expect(new Uint8Array(await file.slice(-5).arrayBuffer())).toEqual(bytes.slice(95));
        expect(new Uint8Array(await file.slice(90, 500).arrayBuffer())).toEqual(bytes.slice(90));
        expect(new Uint8Array(await file.slice(20, 60).slice(5, 10).arrayBuffer())).toEqual(bytes.slice(25, 30));
        expect(file.slice(0, 10, 'audio/dsd').type).toBe('audio/dsd');
        expect(file.slice(50, 40).size).toBe(0);
    });
});
