// src/services/selfAudioTap/byteSpectrum.ts
// 从 PCM 算出和 Web Audio 的 AnalyserNode.getByteFrequencyData 一样的字节频谱（Blackman 窗、2048 点、时间平滑 0.6、-100 到 -30 dB）：
// 画面认的是播放链路那个分析节点的写法，采来的声音换一条路也得是同一个量纲。

export const BYTE_SPECTRUM_SIZE = 2048;
const BINS = BYTE_SPECTRUM_SIZE / 2;
const SMOOTHING = 0.6;
const MIN_DB = -100;
const MAX_DB = -30;

const blackman = Float64Array.from({ length: BYTE_SPECTRUM_SIZE }, (_, n) => {
    const x = (2 * Math.PI * n) / BYTE_SPECTRUM_SIZE;
    return 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
});
const cosTable = Float64Array.from({ length: BINS }, (_, k) => Math.cos((-2 * Math.PI * k) / BYTE_SPECTRUM_SIZE));
const sinTable = Float64Array.from({ length: BINS }, (_, k) => Math.sin((-2 * Math.PI * k) / BYTE_SPECTRUM_SIZE));
const LOG2 = Math.log2(BYTE_SPECTRUM_SIZE);
const bitReversed = Uint16Array.from({ length: BYTE_SPECTRUM_SIZE }, (_, index) => {
    let value = 0;
    for (let bit = 0; bit < LOG2; bit += 1) if (index & (1 << bit)) value |= 1 << (LOG2 - 1 - bit);
    return value;
});

// 原地的基 2 FFT。
const transform = (re: Float64Array, im: Float64Array) => {
    for (let size = 2; size <= BYTE_SPECTRUM_SIZE; size *= 2) {
        const half = size / 2;
        const step = BYTE_SPECTRUM_SIZE / size;
        for (let start = 0; start < BYTE_SPECTRUM_SIZE; start += size) {
            for (let k = 0; k < half; k += 1) {
                const a = start + k;
                const b = a + half;
                const wr = cosTable[k * step];
                const wi = sinTable[k * step];
                const tr = re[b] * wr - im[b] * wi;
                const ti = re[b] * wi + im[b] * wr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
    }
};

export type ByteSpectrum = {
    push: (samples: Int16Array) => void;
    /** 现在的频谱：1024 格，0 到 255。每次调用都按时间平滑推进一步，和 AnalyserNode 一样。 */
    read: () => Uint8Array<ArrayBuffer>;
    reset: () => void;
};

export const createByteSpectrum = (): ByteSpectrum => {
    const ring = new Float64Array(BYTE_SPECTRUM_SIZE);
    const smoothed = new Float64Array(BINS);
    const re = new Float64Array(BYTE_SPECTRUM_SIZE);
    const im = new Float64Array(BYTE_SPECTRUM_SIZE);
    let write = 0;
    return {
        push: (samples) => {
            for (const sample of samples) {
                ring[write] = sample / 32768;
                write = (write + 1) % BYTE_SPECTRUM_SIZE;
            }
        },
        read: () => {
            for (let n = 0; n < BYTE_SPECTRUM_SIZE; n += 1) {
                const at = bitReversed[n];
                re[at] = ring[(write + n) % BYTE_SPECTRUM_SIZE] * blackman[n];
                im[at] = 0;
            }
            transform(re, im);
            const out = new Uint8Array(BINS);
            for (let k = 0; k < BINS; k += 1) {
                const magnitude = Math.hypot(re[k], im[k]) / BYTE_SPECTRUM_SIZE;
                smoothed[k] = SMOOTHING * smoothed[k] + (1 - SMOOTHING) * magnitude;
                const db = smoothed[k] > 0 ? 20 * Math.log10(smoothed[k]) : -Infinity;
                out[k] = Math.max(0, Math.min(255, Math.floor((255 / (MAX_DB - MIN_DB)) * (db - MIN_DB))));
            }
            return out;
        },
        reset: () => {
            ring.fill(0);
            smoothed.fill(0);
            write = 0;
        },
    };
};
