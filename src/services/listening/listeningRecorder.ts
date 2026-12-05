import { create } from 'zustand';
import type { SongResult } from '../../types';
import { PlayerState } from '../../types';
import { usePlaybackStore } from '../../stores/usePlaybackStore';
import { getPlaybackSongKey } from '../../utils/appPlaybackGuards';
import { recordListen } from './listeningDatabase';
import { playVerdict } from './recommend';

// src/services/listening/listeningRecorder.ts
// 盯着播放状态记收听：一首歌从开始放到换走之间实际在放的时间就是「听了多久」。
// 熄屏、退到后台时照样在记（播放也在继续）；应用被划掉时正在听的那首会丢。太短的（不到 1 秒）不记；记下之后 revision 加一，主页据此重算推荐。

type ListeningState = { revision: number; bump: () => void };

/** 收听记录变了的信号。 */
export const useListeningStore = create<ListeningState>(set => ({
    revision: 0,
    bump: () => set(state => ({ revision: state.revision + 1 })),
}));

type Session = { song: SongResult; key: string; startedAt: number; listenedMs: number; playingSince: number | null };

let session: Session | null = null;

/** 听到离结尾不到这么久就停了，算放完了。 */
const ENDED_SLACK_MS = 3_000;

const flush = (now: number): void => {
    const current = session;
    session = null;
    if (!current) return;
    const listenedMs = current.listenedMs + (current.playingSince === null ? 0 : now - current.playingSince);
    const durationMs = current.song.durationMs > 0 ? current.song.durationMs : 0;
    const play = { key: current.key, at: current.startedAt, listenedMs, durationMs };
    if (playVerdict(play) === 'ignored') return;
    void recordListen(current.song, play)
        .then(() => useListeningStore.getState().bump())
        .catch(error => console.warn('[Listening] record failed', error));
};

const sync = (song: SongResult | null, playing: boolean, now: number): void => {
    const key = song ? getPlaybackSongKey(song) : null;
    if (session && session.key !== key) flush(now);
    if (!song || !key) return;
    if (!session) session = { song, key, startedAt: now, listenedMs: 0, playingSince: null };
    if (playing && session.playingSince === null) session.playingSince = now;
    if (!playing && session.playingSince !== null) {
        session.listenedMs += now - session.playingSince;
        session.playingSince = null;
        // 放完停下了（后面没有歌）：这一次就算完了，现在记；再放一遍是新的一次。
        const duration = session.song.durationMs;
        if (duration > 0 && session.listenedMs >= duration - ENDED_SLACK_MS) flush(now);
    }
};

/** 开始记；返回停止的函数。重复调用只装一次。 */
let installed: (() => void) | null = null;
export const installListeningRecorder = (): (() => void) => {
    if (installed) return installed;
    const read = () => {
        const state = usePlaybackStore.getState();
        sync(state.currentSong, state.playerState === PlayerState.PLAYING, Date.now());
    };
    read();
    const unsubscribe = usePlaybackStore.subscribe((state, previous) => {
        if (state.currentSong !== previous.currentSong || state.playerState !== previous.playerState) read();
    });
    installed = () => {
        unsubscribe();
        flush(Date.now());
        installed = null;
    };
    return installed;
};
