// src/utils/httpRangeFile.ts
// 安卓导入本地文件夹时读标签用：一个「按需从本机音频服务（LocalAudioServer）按字节区间去取」的假 File。
//
// 以前每首歌都先把整个文件（几十 MB 的 FLAC）经回环地址整个下成 Blob 再解析，而 music-metadata 读 Blob 时本来就只
// slice 它要的那几段（文件头的标签块、尾部的 ID3v1 / APE，封面直接跳过）。这里给它一个只实现了 size / type / name /
// slice / arrayBuffer 的对象：slice 只记偏移，arrayBuffer 时才发 Range 请求，并且一次多读一段（read-ahead），
// 解析器一个接一个读小块时都落在同一段缓存里。一首歌通常只要一两个请求、几百 KB。

/** 取 [start, end) 这一段字节；end 不含。 */
export type ByteRangeFetch = (start: number, end: number) => Promise<Uint8Array>;

type Segment = { start: number; bytes: Uint8Array };

/** 每次没命中缓存时至少往后多读这么多（解析器连续读的小块落在同一段里）。 */
const READ_AHEAD_BYTES = 256 * 1024;
/** 最多留几段（文件头一段、尾部一两段就够）。 */
const KEPT_SEGMENTS = 8;

/** 带 read-ahead 的区间读取：命中已取过的段直接切，没命中就从 start 起至少取 READ_AHEAD_BYTES。 */
export const createCachedRangeReader = (
    fetchRange: ByteRangeFetch,
    size: number,
    readAhead: number = READ_AHEAD_BYTES,
): ByteRangeFetch => {
    const segments: Segment[] = [];
    return async (start, end) => {
        const from = Math.max(0, start);
        const to = Math.min(size, end);
        if (to <= from) return new Uint8Array(0);
        for (const segment of segments) {
            if (from >= segment.start && to <= segment.start + segment.bytes.length) {
                return segment.bytes.subarray(from - segment.start, to - segment.start);
            }
        }
        const fetchEnd = Math.min(size, Math.max(to, from + readAhead));
        const bytes = await fetchRange(from, fetchEnd);
        if (bytes.length < to - from) throw new Error(`Short range read: wanted ${to - from} bytes at ${from}, got ${bytes.length}`);
        segments.unshift({ start: from, bytes });
        if (segments.length > KEPT_SEGMENTS) segments.pop();
        return bytes.subarray(0, to - from);
    };
};

/** 用 HTTP Range 取一段；服务端必须回 206（回 200 就是不认 Range，交给调用方退回整首下载）。 */
export const fetchHttpByteRange = (url: string): ByteRangeFetch => async (start, end) => {
    const response = await fetch(url, {
        headers: { Range: `bytes=${start}-${end - 1}` },
        credentials: 'omit',
        cache: 'no-store',
    });
    if (response.status !== 206) {
        // 不读正文：一个不认 Range 的 200 会把整首传过来。
        void response.body?.cancel().catch(() => undefined);
        throw new Error(`Range request answered HTTP ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
};

const clampIndex = (value: number | undefined, size: number, fallback: number): number => {
    if (value === undefined || Number.isNaN(value)) return fallback;
    const index = Math.trunc(value);
    return index < 0 ? Math.max(0, size + index) : Math.min(index, size);
};

/** 只有 music-metadata 用到的那几样 Blob / File 的接口；数据在 arrayBuffer() 时才去取。 */
export class RangeFile {
    readonly size: number;
    readonly type: string;
    readonly name: string;
    private readonly read: ByteRangeFetch;
    private readonly offset: number;

    constructor(read: ByteRangeFetch, size: number, type: string, name: string, offset = 0) {
        this.read = read;
        this.size = Math.max(0, size);
        this.type = type;
        this.name = name;
        this.offset = offset;
    }

    slice(start?: number, end?: number, contentType?: string): RangeFile {
        const from = clampIndex(start, this.size, 0);
        const to = Math.max(from, clampIndex(end, this.size, this.size));
        return new RangeFile(this.read, to - from, contentType ?? this.type, this.name, this.offset + from);
    }

    async arrayBuffer(): Promise<ArrayBuffer> {
        const bytes = await this.read(this.offset, this.offset + this.size);
        // 缓存里的段比这一片大：复制出恰好这一片。
        return bytes.slice().buffer;
    }
}

/** 本机音频服务上的一首歌，当成 File 交给解析器。 */
export const createHttpRangeFile = (url: string, size: number, type: string, name: string): RangeFile => (
    new RangeFile(createCachedRangeReader(fetchHttpByteRange(url), size), size, type, name)
);
