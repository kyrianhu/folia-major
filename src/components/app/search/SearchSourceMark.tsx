import React from 'react';
import { HardDrive, Server } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UnifiedSong } from '../../../types';
import { getPlaybackSourceRef } from '../../../utils/appPlaybackGuards';
import { isSongUnavailable } from '../../../services/onlineMusic/songAvailability';
import { PlatformMark } from '../../login/PlatformMark';
import { useSearchSourceLabel } from './SearchTabs';

// src/components/app/search/SearchSourceMark.tsx
// 搜全部来源时，行尾的来源记号：一首歌在几个来源里都有就有几个，点哪个放哪家的。

const SearchSourceMark: React.FC<{ track: UnifiedSong; onPlay: () => void }> = ({ track, onPlay }) => {
    const { t } = useTranslation();
    const getSourceLabel = useSearchSourceLabel();
    const ref = getPlaybackSourceRef(track);
    const label = getSourceLabel(ref.kind === 'online' ? ref.providerId : ref.kind);
    const title = t('search.playFromSource', { source: label });
    return (
        <button
            type="button"
            title={title}
            aria-label={title}
            disabled={isSongUnavailable(track)}
            onClick={onPlay}
            data-search-source-mark={ref.kind === 'online' ? ref.providerId : ref.kind}
            className="grid h-7 w-7 place-items-center rounded-full transition hover:bg-current/10 disabled:cursor-not-allowed disabled:opacity-30"
        >
            {ref.kind === 'online'
                ? <PlatformMark providerId={ref.providerId} label={label} size={18} />
                : ref.kind === 'navidrome' ? <Server size={16} className="opacity-60" /> : <HardDrive size={16} className="opacity-60" />}
        </button>
    );
};

export default SearchSourceMark;
