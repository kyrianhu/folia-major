import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, EyeOff, Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SongResult } from '../../../../types';
import { PlayerState } from '../../../../types';
import type { ListenMix } from '../../../../services/listening/recommend';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';

// src/library/suites/list/forYou/ForYouParts.tsx
// 主页上反复用到的小块：区块标题、横着滚的一排、一首歌的封面卡、推荐歌单的卡片与四宫格封面。

/** 这首是不是正在放的那首，在放还是停着。 */
export const usePlayingState = (song: SongResult): 'playing' | 'paused' | null => usePlaybackStore(state => {
    const current = selectDisplaySong(state);
    if (!current || getPlaybackSongKey(current) !== getPlaybackSongKey(song)) return null;
    return selectDisplayPlayerState(state) === PlayerState.PLAYING ? 'playing' : 'paused';
});

export const PlayingBars: React.FC<{ paused: boolean; className?: string }> = ({ paused, className = '' }) => (
    <span aria-hidden className={`list-playing-bars ${paused ? 'is-paused' : ''} ${className}`}><i /><i /><i /></span>
);

/** 听了多久：不到一小时写分钟。 */
export const useDurationText = () => {
    const { t } = useTranslation();
    return (ms: number): string => {
        const minutes = Math.round(ms / 60_000);
        return minutes < 60
            ? t('libraryList.minutes', { n: minutes })
            : t('libraryList.hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 });
    };
};

/** 一份推荐歌单的标题与说明。 */
export const useMixText = () => {
    const { t } = useTranslation();
    return (mix: ListenMix<SongResult>): { title: string; subtitle: string } => {
        const count = t('libraryList.trackCount', { n: mix.songs.length });
        const withHint = (key: string) => `${t(key)} · ${count}`;
        switch (mix.kind) {
            case 'daily': return { title: t('libraryList.forYouDaily'), subtitle: withHint('libraryList.forYouDailyHint') };
            case 'artist': return { title: t('libraryList.forYouArtistMix', { name: mix.artist ?? '' }), subtitle: withHint('libraryList.forYouArtistMixHint') };
            case 'rediscover': return { title: t('libraryList.forYouRediscover'), subtitle: withHint('libraryList.forYouRediscoverHint') };
            case 'shuffle': return { title: t('libraryList.forYouShuffle'), subtitle: withHint('libraryList.forYouShuffleHint') };
            case 'recent-added': return { title: t('libraryList.forYouRecentAdded'), subtitle: count };
        }
    };
};

/** 一段：标题一行，内容在下面。 */
export const Section: React.FC<{ title: string; hint?: string; name: string; children: React.ReactNode }> = ({ title, hint, name, children }) => (
    <section data-list-section={name} className="min-w-0">
        <div className="flex items-baseline gap-3 px-5 pb-3 pt-7">
            <h2 className="truncate text-[19px] font-bold leading-tight">{title}</h2>
            {hint && <p className="truncate text-[12px] opacity-50">{hint}</p>}
        </div>
        {children}
    </section>
);

/** 横着滚的一排：滚轮、触控板、两边悬停出现的箭头都行。 */
export const ShelfRow: React.FC<{ label: string; gap?: number; children: React.ReactNode }> = ({ label, gap = 16, children }) => {
    const { t } = useTranslation();
    const scrollerRef = useRef<HTMLDivElement>(null);
    const [edges, setEdges] = useState({ left: false, right: false });
    const read = useCallback(() => {
        const scroller = scrollerRef.current;
        if (!scroller) return;
        const next = { left: scroller.scrollLeft > 2, right: scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2 };
        setEdges(previous => (previous.left === next.left && previous.right === next.right ? previous : next));
    }, []);
    useEffect(() => {
        const scroller = scrollerRef.current;
        if (!scroller) return undefined;
        const observer = new ResizeObserver(read);
        observer.observe(scroller);
        if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
        return () => observer.disconnect();
    }, [read]);
    const page = (direction: -1 | 1) => {
        const scroller = scrollerRef.current;
        scroller?.scrollBy({ left: direction * Math.max(200, scroller.clientWidth * 0.8), behavior: 'smooth' });
    };
    const arrow = 'absolute top-1/2 z-[1] grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white opacity-0 transition hover:bg-black/75 focus-visible:opacity-100 group-hover/row:opacity-100';
    return (
        <div className="group/row relative">
            <div ref={scrollerRef} onScroll={read} className="list-shelf-scroll overflow-x-auto overflow-y-hidden">
                <div role="list" aria-label={label} className="flex w-max px-5 pb-2 pt-1" style={{ gap }}>{children}</div>
            </div>
            {edges.left && <button type="button" aria-label={t('libraryList.scrollBack')} onClick={() => page(-1)} className={`${arrow} left-2`}><ChevronLeft size={19} /></button>}
            {edges.right && <button type="button" aria-label={t('libraryList.scrollOn')} onClick={() => page(1)} className={`${arrow} right-2`}><ChevronRight size={19} /></button>}
        </div>
    );
};

const TILE = 140;

/** 一首歌：封面加两行字，点了从这一排里的这首放起；悬停时右上角可以把它从主页拿走。 */
export const SongTile: React.FC<{ song: SongResult; onPlay: () => void; onHide: () => void }> = ({ song, onPlay, onHide }) => {
    const { t } = useTranslation();
    const state = usePlayingState(song);
    const name = formatSongName(song);
    return (
        <div role="listitem" className="group/tile relative shrink-0" style={{ width: TILE }}>
            <button type="button" onClick={onPlay} aria-label={`${t('search.playTrack')} ${song.name}`} className="block w-full text-left focus-visible:outline-none">
                <span className="relative block overflow-hidden rounded-xl ring-[color:var(--text-accent)] group-focus-within/tile:ring-2" style={{ width: TILE, height: TILE }}>
                    <ListCover url={getSongCoverUrl(song)} size={TILE} className="h-full w-full !rounded-xl" />
                    <span className={`absolute inset-0 grid place-items-center bg-black/30 text-white transition-opacity ${state ? 'opacity-100' : 'opacity-0 group-hover/tile:opacity-100'}`}>
                        {state
                            ? <PlayingBars paused={state === 'paused'} className="!h-6 !w-6" />
                            : <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-black"><Play size={17} fill="currentColor" className="translate-x-px" /></span>}
                    </span>
                </span>
                <span className="mt-2 block truncate text-[13px] font-medium leading-5" style={state ? { color: 'var(--text-accent)' } : undefined}>{name}</span>
                <span className="block truncate text-[12px] leading-4 opacity-55">{getSongArtistLabel(song)}</span>
            </button>
            <button
                type="button"
                onClick={onHide}
                aria-label={t('libraryList.removeFromHome')}
                title={t('libraryList.removeFromHome')}
                data-list-hide-home
                className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white opacity-0 transition hover:bg-black/75 focus-visible:opacity-100 group-hover/tile:opacity-100"
            >
                <EyeOff size={14} />
            </button>
        </div>
    );
};

/** 推荐歌单的封面：取前四张不同的封面拼成四宫格，不够四张时用第一张铺满。 */
export const MixMosaic: React.FC<{ songs: readonly SongResult[]; size: number }> = ({ songs, size }) => {
    const covers = [...new Set(songs.map(song => getSongCoverUrl(song)).filter((url): url is string => Boolean(url)))].slice(0, 4);
    if (covers.length < 4) return <ListCover url={covers[0]} size={size} kind="collection" className="h-full w-full !rounded-none" />;
    return (
        <span className="grid h-full w-full grid-cols-2 grid-rows-2 overflow-hidden">
            {covers.map(url => <ListCover key={url} url={url} size={Math.round(size / 2)} className="h-full w-full !rounded-none" />)}
        </span>
    );
};

/** 推荐歌单的底色：按 id 算一个色相，同一张卡每次一样；黄金角散开，相近的 id 也拉得开。 */
export const mixGradient = (seed: string): string => {
    let hash = 0;
    for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    const hue = Math.round((hash % 1000) * 137.508) % 360;
    return `linear-gradient(160deg, hsl(${hue} 52% 42%) 0%, hsl(${(hue + 38) % 360} 56% 26%) 100%)`;
};

const MIX_CARD = 188;

export const MixCard: React.FC<{ mix: ListenMix<SongResult>; onOpen: () => void; onPlay: () => void }> = ({ mix, onOpen, onPlay }) => {
    const { t } = useTranslation();
    const { title, subtitle } = useMixText()(mix);
    return (
        <div role="listitem" className="group/mix relative shrink-0 overflow-hidden rounded-[18px] text-white" style={{ width: MIX_CARD, background: mixGradient(mix.id) }} data-list-mix={mix.id}>
            <button type="button" onClick={onOpen} className="block w-full p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white">
                <span className="block overflow-hidden rounded-xl" style={{ width: MIX_CARD - 24, height: MIX_CARD - 24 }}>
                    <MixMosaic songs={mix.songs} size={MIX_CARD - 24} />
                </span>
                <span className="mt-2.5 block truncate text-[14.5px] font-bold leading-5">{title}</span>
                <span className="mt-0.5 block truncate text-[12px] leading-4 text-white/70">{subtitle}</span>
            </button>
            <button
                type="button"
                onClick={onPlay}
                aria-label={`${t('libraryList.playAll')} ${title}`}
                className="absolute right-5 grid h-10 w-10 place-items-center rounded-full bg-white text-black opacity-0 shadow-lg transition hover:scale-105 focus-visible:opacity-100 group-hover/mix:opacity-100 motion-reduce:transform-none"
                style={{ top: MIX_CARD - 62 }}
            >
                <Play size={17} fill="currentColor" className="translate-x-px" />
            </button>
        </div>
    );
};
