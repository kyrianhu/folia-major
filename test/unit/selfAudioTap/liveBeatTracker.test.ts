import { describe, expect, it } from 'vitest';
import { createByteSpectrum } from '@/services/selfAudioTap/byteSpectrum';
import { createLiveBeatTracker, type LiveBeatEstimate } from '@/services/selfAudioTap/liveBeatTracker';

// test/unit/selfAudioTap/liveBeatTracker.test.ts
// 边听边找拍子：合成的鼓点（每拍一下底鼓、小节第一拍更重、半拍有踩镲）喂进去，估出的速度、拍点和小节第一拍对得上；
// 没有起伏的声音不出拍子。频谱：一个正弦落在它该在的那一格，静音全是 0。

const RATE = 48000;

/** bpm 的鼓点，第一拍在 offsetSec；从 fromSec 起 durationSec 秒。 */
const drums = (bpm: number, durationSec: number, offsetSec = 0.13): Int16Array => {
    const period = 60 / bpm;
    const out = new Int16Array(Math.round(durationSec * RATE));
    let seed = 7;
    const noise = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed / 2147483647) * 2 - 1;
    };
    for (let n = 0; n < out.length; n += 1) {
        const t = n / RATE - offsetSec;
        let value = 0.01 * noise();
        if (t >= 0) {
            const beat = Math.floor(t / period);
            const into = t - beat * period;
            value += (beat % 4 === 0 ? 0.9 : 0.3) * Math.exp(-into * 18) * Math.sin(2 * Math.PI * 58 * into);
            const half = (t + period / 2) % period;
            value += 0.06 * Math.exp(-half * 60) * noise();
        }
        out[n] = Math.max(-1, Math.min(1, value)) * 32767;
    }
    return out;
};

const feed = (samples: Int16Array) => {
    const tracker = createLiveBeatTracker();
    const found: { atSec: number; estimate: LiveBeatEstimate }[] = [];
    for (let at = 0; at < samples.length; at += 480) {
        const estimate = tracker.push(samples.subarray(at, at + 480), RATE);
        if (estimate) found.push({ atSec: Math.min(samples.length, at + 480) / RATE, estimate });
    }
    return found;
};

describe('createLiveBeatTracker', () => {
    it.each([84, 100, 128, 150])('locks on %i BPM, on the beats and on the bar', (bpm) => {
        const period = 60 / bpm;
        const { atSec, estimate } = feed(drums(bpm, 14)).at(-1)!;
        expect(Math.abs(estimate.periodSec - period) / period).toBeLessThan(0.02);
        for (const { inSec, downbeat } of estimate.upcoming.slice(0, 8)) {
            const beats = (atSec + inSec - 0.13) / period;
            expect(Math.abs(beats - Math.round(beats)) * period).toBeLessThan(0.045);
            expect(downbeat).toBe(Math.round(beats) % 4 === 0);
        }
    });

    it('gives nothing before it has heard enough, nor for a steady sound', () => {
        expect(feed(drums(120, 3.5))).toEqual([]);
        const tone = Int16Array.from({ length: RATE * 12 }, (_, n) => Math.sin((2 * Math.PI * 220 * n) / RATE) * 12000);
        expect(feed(tone)).toEqual([]);
        expect(feed(new Int16Array(RATE * 10))).toEqual([]);
    });

    it('drops the tempo it had on reset', () => {
        const tracker = createLiveBeatTracker();
        tracker.push(drums(120, 10), RATE);
        tracker.reset();
        expect(tracker.push(drums(120, 3), RATE)).toBeNull();
    });
});

describe('createByteSpectrum', () => {
    it('puts a tone into its bin, at the level AnalyserNode gives it', () => {
        const spectrum = createByteSpectrum();
        const bin = 64;
        spectrum.push(Int16Array.from({ length: 2048 }, (_, n) => Math.sin((2 * Math.PI * bin * n) / 2048) * 0.1 * 32767));
        let out = spectrum.read();
        for (let step = 0; step < 40; step += 1) out = spectrum.read();
        expect(out.indexOf(Math.max(...out))).toBe(bin);
        // 振幅 0.1 的正弦经 Blackman 窗（增益 0.42）和一半的能量：20·log10(0.021) ≈ -33.6 dB，合 -100..-30 里的 242。
        expect(out[bin]).toBeGreaterThanOrEqual(240);
        expect(out[bin]).toBeLessThanOrEqual(243);
        expect(out[bin + 20]).toBe(0);
    });

    it('is silent on silence, and after a reset', () => {
        const spectrum = createByteSpectrum();
        expect(Math.max(...spectrum.read())).toBe(0);
        spectrum.push(new Int16Array(4096).fill(8000));
        spectrum.read();
        spectrum.reset();
        expect(Math.max(...spectrum.read())).toBe(0);
    });
});
