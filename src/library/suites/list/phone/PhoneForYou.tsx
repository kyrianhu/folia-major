import React from 'react';
import { useTranslation } from 'react-i18next';
import { Flame, Headphones, Sparkles } from 'lucide-react';
import type { SongResult } from '../../../../types';
import type { LibraryPlaybackPort } from '../../../core/shared/ports.contract';
import type { ListenHome, ListenMix } from '../../../../services/listening/recommend';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { useLongPress } from '../../../../hooks/useLongPress';
import { isSongHiddenOnHome, useHiddenHomeSongsStore } from '../../../../stores/useHiddenHomeSongsStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';
import { FoldSection, HScroll, MixMosaic, PlayingBars, RoundPlay, SectionTitle, SongTile, mixGradient, usePlayingState } from './PhoneParts';

// src/library/suites/list/phone/PhoneForYou.tsx
// 主页往下翻的那一屏，学 Apple Music 的主页：为你推荐（每日推荐、常听歌手的合辑、很久没听、最近添加）、最近播放、
// 听歌总结、常听歌手、常听的歌。数据是 useListenHome 从本机收听记录算的；还没听过几首时先放「随便听听」和最近添加，
// 再写一句会越听越准。

/** 一份推荐歌单的标题与说明。 */
export const useMixText = () => {
    const { t } = useTranslation();
    return (mix: ListenMix<SongResult>): { title: string; subtitle: string } => {
        const count = t('libraryList.trackCount', { n: mix.songs.length });
        switch (mix.kind) {
            case 'daily': return { title: t('libraryList.forYouDaily'), subtitle: `${t('libraryList.forYouDailyHint')} · ${count}` };
            case 'artist': return { title: t('libraryList.forYouArtistMix', { name: mix.artist ?? '' }), subtitle: `${t('libraryList.forYouArtistMixHint')} · ${count}` };
            case 'rediscover': return { title: t('libraryList.forYouRediscover'), subtitle: `${t('libraryList.forYouRediscoverHint')} · ${count}` };
            case 'recent-added': return { title: t('libraryList.forYouRecentAdded'), subtitle: count };
            case 'shuffle': return { title: t('libraryList.forYouShuffle'), subtitle: `${t('libraryList.forYouShuffleHint')} · ${count}` };
            default: return { title: '', subtitle: count };
        }
    };
};

const MixCard: React.FC<{ mix: ListenMix<SongResult>; onOpen: () => void; onPlay: () => void }> = ({ mix, onOpen, onPlay }) => {
    const { t } = useTranslation();
    const { title, subtitle } = useMixText()(mix);
    const width = 214;
    return (
        <button
            type="button"
            role="listitem"
            onClick={onOpen}
            data-list-mix={mix.id}
            className="phone-pressable relative block shrink-0 overflow-hidden rounded-[22px] text-left text-white shadow-[0_16px_30px_-14px_rgba(0,0,0,0.55)]"
            style={{ width, background: mixGradient(mix.id) }}
        >
            <span className="block p-3 pb-0">
                <span className="block overflow-hidden rounded-[14px]" style={{ width: width - 24, height: width - 24 }}>
                    <MixMosaic songs={mix.songs} size={width - 24} />
                </span>
            </span>
            <span className="flex items-end gap-2 p-3.5">
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15.5px] font-bold leading-5">{title}</span>
                    <span className="mt-0.5 block truncate text-[12px] leading-4 text-white/70">{subtitle}</span>
                </span>
                <RoundPlay label={t('libraryList.playAll')} onClick={onPlay} size={36} />
            </span>
        </button>
    );
};

const formatDuration = (ms: number, t: (key: string, options?: Record<string, unknown>) => string): string => {
    const minutes = Math.round(ms / 60_000);
    if (minutes < 60) return t('libraryList.minutes', { n: minutes });
    return t('libraryList.hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 });
};

const SummaryCard: React.FC<{
    home: ListenHome<SongResult>;
    onPlaySong: (song: SongResult) => void;
    onSongLongPress?: (song: SongResult) => void;
    hideTopSong?: boolean;
}> = ({ home, onPlaySong, onSongLongPress, hideTopSong = false }) => {
    const { t } = useTranslation();
    const { summary } = home;
    const topSongLongPress = useLongPress(summary.topSong && onSongLongPress ? () => onSongLongPress(summary.topSong!.song) : undefined);
    return (
        <div className="mx-4 overflow-hidden rounded-[24px] p-4" data-list-summary style={{ background: 'linear-gradient(150deg, color-mix(in srgb, var(--text-accent) 22%, var(--bg-color)) 0%, color-mix(in srgb, var(--text-primary) 6%, var(--bg-color)) 100%)' }}>
            <p className="text-[12.5px] font-semibold opacity-60">{t('libraryList.summaryWeek')}</p>
            <p className="mt-1 text-[30px] font-bold leading-tight tracking-tight">{formatDuration(summary.weekListenedMs, t)}</p>
            <p className="mt-1 text-[13px] opacity-65">
                {t('libraryList.summaryCounts', { plays: summary.weekPlays, songs: summary.weekSongs })}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] p-3">
                    <Flame size={18} className="opacity-70" style={{ color: 'var(--text-accent)' }} />
                    <p className="mt-1.5 text-[20px] font-bold leading-tight">{t('libraryList.summaryStreak', { n: summary.streakDays })}</p>
                    <p className="text-[11.5px] opacity-55">{t('libraryList.summaryStreakHint')}</p>
                </div>
                <div className="rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] p-3">
                    <Headphones size={18} className="opacity-70" style={{ color: 'var(--text-accent)' }} />
                    <p className="mt-1.5 text-[20px] font-bold leading-tight">{formatDuration(summary.monthListenedMs, t)}</p>
                    <p className="text-[11.5px] opacity-55">{t('libraryList.summaryMonth', { n: summary.monthPlays })}</p>
                </div>
            </div>
            {summary.topSong && !hideTopSong && (
                <button
                    type="button"
                    onClick={() => summary.topSong && onPlaySong(summary.topSong.song)}
                    {...topSongLongPress}
                    className="phone-pressable mt-2.5 flex w-full select-none items-center gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] p-2.5 text-left"
                >
                    <ListCover url={getSongCoverUrl(summary.topSong.song)} size={52} className="h-[52px] w-[52px] !rounded-xl" />
                    <span className="min-w-0 flex-1">
                        <span className="block text-[11.5px] opacity-55">{t('libraryList.summaryTopSong')}</span>
                        <span className="block truncate text-[14.5px] font-semibold">{formatSongName(summary.topSong.song)}</span>
                        <span className="block truncate text-[12px] opacity-55">{getSongArtistLabel(summary.topSong.song)} · {t('libraryList.playCount', { n: summary.topSong.plays })}</span>
                    </span>
                </button>
            )}
            {summary.topArtist && (
                <div className="mt-2.5 flex items-center gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] p-2.5">
                    <ListCover url={getSongCoverUrl(summary.topArtist.cover)} size={52} kind="artist" className="h-[52px] w-[52px]" />
                    <span className="min-w-0 flex-1">
                        <span className="block text-[11.5px] opacity-55">{t('libraryList.summaryTopArtist')}</span>
                        <span className="block truncate text-[14.5px] font-semibold">{summary.topArtist.name}</span>
                        <span className="block truncate text-[12px] opacity-55">{t('libraryList.playCount', { n: summary.topArtist.plays })} · {formatDuration(summary.topArtist.listenedMs, t)}</span>
                    </span>
                </div>
            )}
        </div>
    );
};

const TopSongRow: React.FC<{ song: SongResult; rank: number; plays: number; onPlay: () => void; onLongPress?: () => void }> = ({ song, rank, plays, onPlay, onLongPress }) => {
    const { t } = useTranslation();
    const state = usePlayingState(song);
    const longPress = useLongPress(onLongPress);
    return (
        <button type="button" onClick={onPlay} {...longPress} className="phone-pressable flex w-full select-none items-center gap-3 px-4 py-1.5 text-left">
            <span className="w-5 shrink-0 text-center text-[15px] font-bold opacity-45">{rank}</span>
            <span className="relative">
                <ListCover url={getSongCoverUrl(song)} size={48} className="h-12 w-12 !rounded-lg" />
                {state && <span className="absolute inset-0 grid place-items-center rounded-lg bg-black/35 text-white"><PlayingBars paused={state === 'paused'} /></span>}
            </span>
            <span className="min-w-0 flex-1 border-b border-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] pb-2.5 pt-1">
                <span className="block truncate text-[14.5px] font-medium" style={state ? { color: 'var(--text-accent)' } : undefined}>{formatSongName(song)}</span>
                <span className="block truncate text-[12px] opacity-55">{getSongArtistLabel(song)} · {t('libraryList.playCount', { n: plays })}</span>
            </span>
        </button>
    );
};

type PhoneForYouProps = {
    home: ListenHome<SongResult> | null;
    playback: LibraryPlaybackPort;
    onOpenMix: (id: string) => void;
    onSongLongPress?: (song: SongResult) => void;
};

/** 主页里能打开的那几份推荐歌单，按显示的先后。 */
export const listedMixes = (home: ListenHome<SongResult>): ListenMix<SongResult>[] => [
    ...(home.daily ? [home.daily] : home.shuffle ? [home.shuffle] : []),
    ...home.artistMixes,
    ...(home.rediscover ? [home.rediscover] : []),
    ...(home.recentlyAdded ? [home.recentlyAdded] : []),
    ...(home.daily && home.shuffle ? [home.shuffle] : []),
];

const PhoneForYou: React.FC<PhoneForYouProps> = ({ home, playback, onOpenMix, onSongLongPress }) => {
    const { t } = useTranslation();
    const hiddenSongs = useHiddenHomeSongsStore(state => state.hidden);
    if (!home) {
        return <p className="px-6 py-16 text-center text-[13px] opacity-55">{t('playlist.loading')}</p>;
    }
    const mixes = listedMixes(home);
    const visibleRecent = home.recentlyPlayed.filter(song => !isSongHiddenOnHome(hiddenSongs, song));
    const visibleTopSongs = home.topSongs.filter(entry => !isSongHiddenOnHome(hiddenSongs, entry.song));
    const hideSummaryTopSong = Boolean(home.summary.topSong && isSongHiddenOnHome(hiddenSongs, home.summary.topSong.song));
    const playFrom = (songs: readonly SongResult[], song: SongResult) => playback.playTrack(song, [...songs]);

    return (
        <div data-list-for-you className="pb-4">
            <SectionTitle title={t('libraryList.forYou')} subtitle={home.hasHistory ? t('libraryList.forYouHint') : undefined} />
            {!home.hasHistory && (
                <div className="mx-4 mb-3 flex items-center gap-3 rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] px-4 py-3 text-[13px]">
                    <Sparkles size={18} className="shrink-0" style={{ color: 'var(--text-accent)' }} />
                    <span className="opacity-75">{t('libraryList.forYouColdStart')}</span>
                </div>
            )}
            {mixes.length > 0 ? (
                <HScroll label={t('libraryList.forYou')} gap={14}>
                    {mixes.map(mix => (
                        <MixCard key={mix.id} mix={mix} onOpen={() => onOpenMix(mix.id)} onPlay={() => playback.playAll(mix.songs)} />
                    ))}
                </HScroll>
            ) : (
                <p className="px-4 text-[13px] opacity-55">{t('libraryList.mineNoSongs')}</p>
            )}

            {visibleRecent.length > 0 && (
                <>
                    <SectionTitle title={t('libraryList.recentlyPlayed')} />
                    <HScroll label={t('libraryList.recentlyPlayed')}>
                        {visibleRecent.map(song => (
                            <SongTile
                                key={getPlaybackSongKey(song)}
                                song={song}
                                size={136}
                                onPlay={() => playFrom(visibleRecent, song)}
                                onLongPress={onSongLongPress ? () => onSongLongPress(song) : undefined}
                            />
                        ))}
                    </HScroll>
                </>
            )}

            {home.hasHistory && (
                <FoldSection id="summary" title={t('libraryList.summary')}>
                    <SummaryCard
                        home={home}
                        hideTopSong={hideSummaryTopSong}
                        onPlaySong={song => playFrom(visibleTopSongs.map(entry => entry.song), song)}
                        onSongLongPress={onSongLongPress}
                    />
                </FoldSection>
            )}

            {home.topArtists.length > 0 && (
                <FoldSection id="top-artists" title={t('libraryList.topArtists')} subtitle={t('libraryList.last30Days')}>
                    <HScroll label={t('libraryList.topArtists')} gap={16}>
                        {home.topArtists.map(artist => {
                            const mix = home.artistMixes.find(candidate => candidate.artist === artist.name);
                            return (
                                <button
                                    key={artist.name}
                                    type="button"
                                    role="listitem"
                                    onClick={() => (mix ? onOpenMix(mix.id) : playback.playTrack(artist.cover, [artist.cover]))}
                                    className="phone-pressable block w-[96px] shrink-0 text-center"
                                >
                                    <ListCover url={getSongCoverUrl(artist.cover)} size={96} kind="artist" className="h-24 w-24 shadow-[0_10px_22px_-10px_rgba(0,0,0,0.5)]" />
                                    <span className="mt-2 block truncate text-[13px] font-medium">{artist.name}</span>
                                    <span className="block truncate text-[11.5px] opacity-55">{t('libraryList.playCount', { n: artist.plays })}</span>
                                </button>
                            );
                        })}
                    </HScroll>
                </FoldSection>
            )}

            {visibleTopSongs.length > 0 && (
                <FoldSection id="top-songs" title={t('libraryList.topSongs')} subtitle={t('libraryList.last30Days')}>
                    {visibleTopSongs.slice(0, 8).map((entry, index) => (
                        <TopSongRow
                            key={getPlaybackSongKey(entry.song)}
                            song={entry.song}
                            rank={index + 1}
                            plays={entry.plays}
                            onPlay={() => playFrom(visibleTopSongs.map(top => top.song), entry.song)}
                            onLongPress={onSongLongPress ? () => onSongLongPress(entry.song) : undefined}
                        />
                    ))}
                </FoldSection>
            )}
        </div>
    );
};

export default PhoneForYou;
