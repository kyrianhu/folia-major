// src/services/selfAudioTap/liveBeatTracker.ts
// 边听边找拍子（纯函数式的状态机，不碰 DOM）：10 毫秒一格的起音强度，按最近 8 秒的自相关定速度，按梳状滤波定拍点，
// 四拍一循环里低频最重的那一拍算小节第一拍。锁定（连着两次估出同一个速度）之前不出拍子：宁可没有，也不乱跳。

const HOP_SEC = 0.01;
const WINDOW_HOPS = 800;
/** 至少听这么久才开始估。 */
const MIN_HOPS = 400;
const ESTIMATE_EVERY_HOPS = 50;
/** 60–180 BPM。 */
const MIN_LAG = 33;
const MAX_LAG = 100;
const PREFERRED_LAG = 50;
const MIN_CONFIDENCE = 0.12;
/** 起音强度的方差不到这么多就是没有起伏的声音：长音、环境声，里面的微小涨落不算拍子。 */
const MIN_VARIANCE = 2e-3;
/** 一格之内对数能量涨不到这么多不算起音：长音每格装的周期数不整，自己就有这点涨落。 */
const RISE_FLOOR = 0.25;
const SAME_TEMPO = 0.04;
const BEATS_PER_BAR = 4;

export type LiveBeatEstimate = {
    /** 一拍多长（秒）。 */
    periodSec: number;
    /** 接下来的拍子，离此刻多久（秒，从近到远）；downbeat 是小节第一拍。 */
    upcoming: { inSec: number; downbeat: boolean }[];
};

export type LiveBeatTracker = {
    /** 喂一段单声道 PCM；估出新结果时回它（大约每半秒一次），没锁定时为 null。 */
    push: (samples: Int16Array, sampleRate: number) => LiveBeatEstimate | null;
    reset: () => void;
};

const interpolate = (values: Float64Array, at: number): number => {
    const low = Math.floor(at);
    if (low < 0 || low + 1 >= values.length) return 0;
    const mix = at - low;
    return values[low] * (1 - mix) + values[low + 1] * mix;
};

/** 自相关最高的那个间隔（格），抛物线插值到小数；越偏离 120 BPM 越要强才选它。 */
const findPeriod = (onset: Float64Array): { lag: number; confidence: number } | null => {
    let mean = 0;
    for (const value of onset) mean += value;
    mean /= onset.length;
    const at = (lag: number) => {
        let sum = 0;
        for (let index = lag; index < onset.length; index += 1) sum += (onset[index] - mean) * (onset[index - lag] - mean);
        return sum / (onset.length - lag);
    };
    const zero = at(0);
    if (zero < MIN_VARIANCE) return null;
    let best = 0;
    let bestScore = -Infinity;
    for (let lag = MIN_LAG; lag <= MAX_LAG; lag += 1) {
        // 两拍、四拍处也有峰的才是拍子，不是偶然的间隔。
        const strength = at(lag) + 0.5 * at(Math.min(onset.length - 1, lag * 2));
        const distance = Math.log2(lag / PREFERRED_LAG);
        const score = strength * Math.exp(-0.5 * (distance / 0.9) ** 2);
        if (score > bestScore) {
            bestScore = score;
            best = lag;
        }
    }
    const left = at(best - 1);
    const middle = at(best);
    const right = at(best + 1);
    const curve = left - 2 * middle + right;
    const shift = curve < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (left - right)) / curve)) : 0;
    return { lag: best + shift, confidence: middle / zero };
};

/** 这个间隔下拍点落在哪：最后一格往前数多少格是最近的一拍。 */
const findPhase = (onset: Float64Array, lag: number): number => {
    const last = onset.length - 1;
    let best = 0;
    let bestScore = -Infinity;
    for (let back = 0; back < lag; back += 0.5) {
        let score = 0;
        let weight = 1;
        for (let at = last - back; at >= 0; at -= lag) {
            score += weight * interpolate(onset, at);
            weight *= 0.94;
        }
        if (score > bestScore) {
            bestScore = score;
            best = back;
        }
    }
    return best;
};

export const createLiveBeatTracker = (): LiveBeatTracker => {
    let hopSamples = 0;
    let filled = 0;
    let lowEnergy = 0;
    let highEnergy = 0;
    let low = 0;
    let previousSample = 0;
    let lastLow = 0;
    let lastHigh = 0;
    let onsets: number[] = [];
    let lowOnsets: number[] = [];
    let hopsSinceEstimate = 0;
    let candidate: number | null = null;
    let locked: number | null = null;

    const reset = () => {
        hopSamples = 0;
        filled = 0;
        lowEnergy = 0;
        highEnergy = 0;
        low = 0;
        previousSample = 0;
        lastLow = 0;
        lastHigh = 0;
        onsets = [];
        lowOnsets = [];
        hopsSinceEstimate = 0;
        candidate = null;
        locked = null;
    };

    const near = (value: number | null, lag: number): value is number => value !== null && Math.abs(lag - value) / value < SAME_TEMPO;

    const estimate = (): LiveBeatEstimate | null => {
        const onset = Float64Array.from(onsets);
        const found = findPeriod(onset);
        if (!found || found.confidence < MIN_CONFIDENCE) {
            candidate = null;
            locked = null;
            return null;
        }
        if (near(locked, found.lag)) locked = locked * 0.7 + found.lag * 0.3;
        else if (near(candidate, found.lag)) locked = found.lag;
        candidate = found.lag;
        if (!near(locked, found.lag)) return null;
        const period = locked;
        const back = findPhase(onset, period);
        // 最近的几拍按四拍一循环分四组，哪一组低频起音最重，哪一组就是第一拍。
        const lows = Float64Array.from(lowOnsets);
        const sums = new Array<number>(BEATS_PER_BAR).fill(0);
        const counts = new Array<number>(BEATS_PER_BAR).fill(0);
        let beat = 0;
        for (let at = lows.length - 1 - back; at >= 0; at -= period) {
            counts[beat % BEATS_PER_BAR] += 1;
            sums[beat % BEATS_PER_BAR] += Math.max(interpolate(lows, at - 1), interpolate(lows, at), interpolate(lows, at + 1));
            beat += 1;
        }
        const means = sums.map((sum, index) => (counts[index] > 0 ? sum / counts[index] : 0));
        const first = means.indexOf(Math.max(...means));
        const upcoming = Array.from({ length: 12 }, (_, index) => {
            const ahead = index + 1;
            return {
                inSec: (ahead * period - back) * HOP_SEC,
                downbeat: (((ahead + first) % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR === 0,
            };
        }).filter(item => item.inSec > 0);
        return { periodSec: period * HOP_SEC, upcoming };
    };

    const closeHop = () => {
        const lowLevel = Math.log1p(1000 * (lowEnergy / filled));
        const highLevel = Math.log1p(1000 * (highEnergy / filled));
        const lowRise = Math.max(0, lowLevel - lastLow - RISE_FLOOR);
        const highRise = Math.max(0, highLevel - lastHigh - RISE_FLOOR);
        lastLow = lowLevel;
        lastHigh = highLevel;
        onsets.push(lowRise + 0.6 * highRise);
        lowOnsets.push(lowRise);
        if (onsets.length > WINDOW_HOPS) {
            onsets.shift();
            lowOnsets.shift();
        }
        filled = 0;
        lowEnergy = 0;
        highEnergy = 0;
        hopsSinceEstimate += 1;
    };

    return {
        push: (samples, sampleRate) => {
            hopSamples = Math.max(1, Math.round(sampleRate * HOP_SEC));
            // 一阶低通，拐点约 150 Hz；高频那一路用相邻两点的差。
            const alpha = 1 - Math.exp((-2 * Math.PI * 150) / sampleRate);
            let result: LiveBeatEstimate | null = null;
            for (const raw of samples) {
                const sample = raw / 32768;
                low += alpha * (sample - low);
                const high = sample - previousSample;
                previousSample = sample;
                lowEnergy += low * low;
                highEnergy += high * high;
                filled += 1;
                if (filled < hopSamples) continue;
                closeHop();
                if (hopsSinceEstimate >= ESTIMATE_EVERY_HOPS && onsets.length >= MIN_HOPS) {
                    hopsSinceEstimate = 0;
                    result = estimate();
                }
            }
            return result;
        },
        reset,
    };
};
