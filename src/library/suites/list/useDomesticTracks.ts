import { useEffect, useMemo } from 'react';
import type { SongResult } from '../../../types';
import { domesticSong, requestDomesticNames } from '../../../services/unifiedLibrary/unifiedLibrary';
import { useUnifiedLibrarySettingsStore } from '../../../stores/useUnifiedLibrarySettingsStore';
import { useUnifiedLibraryStore } from '../../../stores/useUnifiedLibraryStore';

// src/library/suites/list/useDomesticTracks.ts
// 歌单、专辑、歌手页的歌按国区叫法写（开着那个选项时）。查到一批换一批；没开、没查到的就是原来那个数组里原来那首。

const NONE: SongResult[] = [];

export const useDomesticTracks = (tracks: SongResult[] | undefined): SongResult[] => {
    const enabled = useUnifiedLibrarySettingsStore(state => state.domesticNames);
    const names = useUnifiedLibraryStore(state => state.names);
    useEffect(() => {
        if (enabled && tracks && tracks.length > 0) requestDomesticNames(tracks);
    }, [enabled, tracks]);
    return useMemo(() => {
        if (!tracks) return NONE;
        if (!enabled) return tracks;
        const written = tracks.map(track => domesticSong(track, names));
        return written.some((track, index) => track !== tracks[index]) ? written : tracks;
    }, [enabled, names, tracks]);
};
