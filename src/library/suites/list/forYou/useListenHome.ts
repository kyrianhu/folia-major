import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { SongResult } from '../../../../types';
import { readListening, type ListenPlayRow, type ListenSongRow } from '../../../../services/listening/listeningDatabase';
import { useListeningStore } from '../../../../services/listening/listeningRecorder';
import { buildListenHome, type ListenCandidate, type ListenHome } from '../../../../services/listening/recommend';
import type { MineEntry } from '../mine/useMineData';

// src/library/suites/list/forYou/useListenHome.ts
// 主页要的推荐与总结：把本机的收听记录和合成一张的总表交给 services/listening/recommend 算。
// 几千首的曲库全部打一遍分要几十毫秒，经 useDeferredValue 排在滚动、切歌后面。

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
            .catch((error: unknown) => {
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
