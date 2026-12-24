import React from 'react';
import { useTranslation } from 'react-i18next';
import { Flame, Headphones } from 'lucide-react';
import type { SongResult } from '../../../../types';
import type { ListenSummary } from '../../../../services/listening/recommend';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';
import { useDurationText } from './ForYouParts';

// src/library/suites/list/forYou/ListenSummaryPanel.tsx
// 听歌总结：最近 7 天听了多久，连续几天、本月多少，这周最常听的歌和歌手。

const TILE = 'rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]';

type ListenSummaryPanelProps = {
    summary: ListenSummary<SongResult>;
    /** 从主页拿走了的歌不在这里提。 */
    hidesTopSong: boolean;
    onPlayTopSong: (song: SongResult) => void;
};

const ListenSummaryPanel: React.FC<ListenSummaryPanelProps> = ({ summary, hidesTopSong, onPlayTopSong }) => {
    const { t } = useTranslation();
    const durationText = useDurationText();
    const topSong = hidesTopSong ? null : summary.topSong;
    return (
        <div className="mx-5 grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]" data-list-summary>
            <div className={`${TILE} p-4`}>
                <p className="text-[12px] font-semibold opacity-55">{t('libraryList.summaryWeek')}</p>
                <p className="mt-1 text-[24px] font-bold leading-tight">{durationText(summary.weekListenedMs)}</p>
                <p className="mt-1 text-[12px] opacity-60">{t('libraryList.summaryCounts', { plays: summary.weekPlays, songs: summary.weekSongs })}</p>
            </div>
            <div className={`${TILE} p-4`}>
                <p className="flex items-center gap-1.5 text-[12px] font-semibold opacity-55"><Headphones size={14} aria-hidden />{t('libraryList.summaryMonth', { n: summary.monthPlays })}</p>
                <p className="mt-1 text-[24px] font-bold leading-tight">{durationText(summary.monthListenedMs)}</p>
                <p className="mt-1 flex items-center gap-1.5 text-[12px] opacity-60"><Flame size={14} aria-hidden />{t('libraryList.summaryStreakHint')} {t('libraryList.summaryStreak', { n: summary.streakDays })}</p>
            </div>
            {topSong && (
                <button type="button" onClick={() => onPlayTopSong(topSong.song)} className={`${TILE} flex items-center gap-3 p-3 text-left transition hover:bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)]`}>
                    <ListCover url={getSongCoverUrl(topSong.song)} size={64} className="h-16 w-16 !rounded-xl" />
                    <span className="min-w-0 flex-1">
                        <span className="block text-[11.5px] opacity-55">{t('libraryList.summaryTopSong')}</span>
                        <span className="mt-0.5 block truncate text-[14px] font-semibold">{formatSongName(topSong.song)}</span>
                        <span className="block truncate text-[12px] opacity-55">{getSongArtistLabel(topSong.song)} · {t('libraryList.playCount', { n: topSong.plays })}</span>
                    </span>
                </button>
            )}
            {summary.topArtist && (
                <div className={`${TILE} flex items-center gap-3 p-3`}>
                    <ListCover url={getSongCoverUrl(summary.topArtist.cover)} size={64} kind="artist" className="h-16 w-16" />
                    <span className="min-w-0 flex-1">
                        <span className="block text-[11.5px] opacity-55">{t('libraryList.summaryTopArtist')}</span>
                        <span className="mt-0.5 block truncate text-[14px] font-semibold">{summary.topArtist.name}</span>
                        <span className="block truncate text-[12px] opacity-55">{t('libraryList.playCount', { n: summary.topArtist.plays })} · {durationText(summary.topArtist.listenedMs)}</span>
                    </span>
                </div>
            )}
        </div>
    );
};

export default ListenSummaryPanel;
