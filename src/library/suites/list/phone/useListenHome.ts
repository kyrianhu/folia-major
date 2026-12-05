import { useEffect, useMemo, useState } from 'react';
import type { SongResult } from '../../../../types';
import { readListening, type ListenPlayRow, type ListenSongRow } from '../../../../services/listening/listeningDatabase';
import { useListeningStore } from '../../../../services/listening/listeningRecorder';
import { buildListenHome, type ListenCandidate, type ListenHome } from '../../../../services/listening/recommend';
import type { MineEntry } from '../mine/useMineData';

// src/library/suites/list/phone/useListenHome.ts
// 主页下半截要的推荐与总结：把本机的收听记录和合成一张的总表交给 services/listening/recommend 算。
// 总表里的一行可能有几个平台的版本，收听记录按哪个版本的 key 记的都算到这一行；听过但不在曲库里的歌（搜索里点的）也算候选。

type Listening = { plays: ListenPlayRow[]; songs: ListenSongRow[] };

export const useListenHome = (entries: readonly MineEntry[]): ListenHome<SongResult> | null => {
    const revision = useListeningStore(state => state.revision);
    const [listening, setListening] = useState<Listening | null>(null);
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
        if (!listening) return null;
        const candidates: ListenCandidate<SongResult>[] = entries.map((entry, index) => ({
            key: entry.keys[0] ?? entry.row.id,
            aliases: entry.keys,
            song: entry.song,
            title: entry.song.name,
            artist: entry.song.artists[0]?.name ?? '',
            liked: entry.row.liked.size > 0,
            libraryIndex: index,
        }));
        const known = new Set(entries.flatMap(entry => entry.keys));
        for (const row of listening.songs) {
            if (known.has(row.key)) continue;
            candidates.push({ key: row.key, song: row.song, title: row.song.name, artist: row.song.artists[0]?.name ?? '', liked: false });
        }
        return buildListenHome(listening.plays, candidates, Date.now());
    }, [entries, listening]);
};
