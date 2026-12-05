import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { SongResult } from '../../../../types';
import { readListening, type ListenPlayRow, type ListenSongRow } from '../../../../services/listening/listeningDatabase';
import { useListeningStore } from '../../../../services/listening/listeningRecorder';
import { buildListenHome, type ListenCandidate, type ListenHome } from '../../../../services/listening/recommend';
import type { MineEntry } from '../mine/useMineData';

// src/library/suites/list/phone/useListenHome.ts
// 主页下半截要的推荐与总结：把本机的收听记录和合成一张的总表交给 services/listening/recommend 算。
// 使用 useDeferredValue 让出高优先级交互（滑动/切歌），避免大曲库全量打分阻塞主线程。

type Listening = { plays: ListenPlayRow[]; songs: ListenSongRow[] };

export const useListenHome = (entries: readonly MineEntry[]): ListenHome<SongResult> | null => {
    const revision = useListeningStore(state => state.revision);
    const [listening, setListening] = useState<Listening | null>(null);
    const deferredEntries = useDeferredValue(entries);
    const deferredListening = useDeferredValue(listening);

    useEffect(() => {
        let cancelled = false;
        readListening()
            .then(next => {
                if (!cancelled) setListening(next);
            })
            .catch(error => {
                console.warn('[Listening] read failed', error);
                if (!cancelled) setListening({ plays: [], songs: [] });
            });
        return () => {
            cancelled = true;
        };
    }, [revision]);

    return useMemo(() => {
        if (!deferredListening) return null;
        const candidates: ListenCandidate<SongResult>[] = deferredEntries.map((entry, index) => ({
            key: entry.keys[0] ?? entry.row.id,
            aliases: entry.keys,
            song: entry.song,
            title: entry.song.name,
            artist: entry.song.artists[0]?.name ?? '',
            liked: entry.row.liked.size > 0,
            libraryIndex: index,
        }));
        const known = new Set(deferredEntries.flatMap(entry => entry.keys));
        for (const row of deferredListening.songs) {
            if (known.has(row.key)) continue;
            candidates.push({ key: row.key, song: row.song, title: row.song.name, artist: row.song.artists[0]?.name ?? '', liked: false });
        }
        return buildListenHome(deferredListening.plays, candidates, Date.now());
    }, [deferredEntries, deferredListening]);
};
