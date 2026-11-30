import { beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/selfAudioTap/liveBeats.test.ts
// 估出来的拍子怎么接进节拍时钟：现在以前的留着、以后的换新、刚响过的不再响；模型分析过的整首不插手；换歌不串。

const load = async () => {
    vi.resetModules();
    const live = await import('@/services/beatFx/beatFxLive');
    const tap = await import('@/services/selfAudioTap/selfAudioTap');
    return { ...live, ...tap };
};
const upcoming = (...seconds: number[]) => seconds.map((inSec, index) => ({ inSec, downbeat: index === 0 }));

describe('applyLiveBeats', () => {
    let now = 1000;
    beforeEach(() => {
        now = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
    });
    const step = (tick: Awaited<ReturnType<typeof load>>['tickBeatFx'], heard: number | null) => {
        now += 16;
        tick(null, null, heard);
    };

    it('keeps what was heard, replaces what is ahead and fires each beat once', async () => {
        const m = await load();
        m.beginBeatFxTrack('a');
        step(m.tickBeatFx, 10);
        m.applyLiveBeats({ periodSec: 0.5, upcoming: upcoming(0.1, 0.6, 1.1) });
        expect(m.getBeatFxEvents().map(event => +event.t.toFixed(2))).toEqual([10.1, 10.6, 11.1]);
        expect(m.getBeatFxEvents()[0].kind).toBe('downbeat');
        step(m.tickBeatFx, 10.05);
        step(m.tickBeatFx, 10.15);
        expect(m.getBeatFxFiredCounts().beats).toBe(1);
        // A new estimate just after the beat puts it a little later: it does not sound again.
        m.applyLiveBeats({ periodSec: 0.5, upcoming: upcoming(0.02, 0.5, 1) });
        expect(m.getBeatFxEvents().map(event => +event.t.toFixed(2))).toEqual([10.1, 10.65, 11.15]);
        step(m.tickBeatFx, 10.3);
        expect(m.getBeatFxFiredCounts().beats).toBe(1);
        expect(m.getBeatFxBeatPeriod()).toBe(0.5);
    });

    it('leaves the whole-track list of the model alone, whichever came first', async () => {
        const m = await load();
        const whole = Array.from({ length: 200 }, (_, index) => ({ t: index, kind: 'beat' as const }));
        m.beginBeatFxTrack('a');
        m.setBeatFxEvents('a', whole, 'beat_this');
        step(m.tickBeatFx, 10);
        m.applyLiveBeats({ periodSec: 0.5, upcoming: upcoming(0.1) });
        expect(m.getBeatFxEvents()).toBe(whole);

        m.beginBeatFxTrack('b');
        step(m.tickBeatFx, 10);
        m.applyLiveBeats({ periodSec: 0.5, upcoming: upcoming(0.1) });
        m.setBeatFxEvents('b', whole, 'beat_this');
        step(m.tickBeatFx, 10.1);
        m.applyLiveBeats({ periodSec: 0.5, upcoming: upcoming(0.1) });
        expect(m.getBeatFxEvents()).toBe(whole);
    });

    it('writes nothing while nothing is heard', async () => {
        const m = await load();
        m.applyLiveBeats({ periodSec: 0.5, upcoming: upcoming(0.1) });
        m.beginBeatFxTrack('a');
        step(m.tickBeatFx, null);
        m.applyLiveBeats({ periodSec: 0.5, upcoming: upcoming(0.1) });
        expect(m.getBeatFxEvents()).toEqual([]);
    });
});
