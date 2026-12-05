import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ChevronRight, Play } from 'lucide-react';
import type { SongResult } from '../../../../types';
import { PlayerState } from '../../../../types';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';

// src/library/suites/list/phone/PhoneParts.tsx
// 手机主页上反复用到的小块：区块标题、横着滚的一排、一首歌的封面卡、推荐歌单的四宫格封面、正在播放的跳动条。

/** 这首是不是正在放的那首，在放还是停着。 */
export const usePlayingState = (song: SongResult | null | undefined): 'playing' | 'paused' | null => usePlaybackStore(state => {
    const current = selectDisplaySong(state);
    if (!song || !current || getPlaybackSongKey(current) !== getPlaybackSongKey(song)) return null;
    return selectDisplayPlayerState(state) === PlayerState.PLAYING ? 'playing' : 'paused';
});

export const PlayingBars: React.FC<{ paused: boolean; className?: string }> = ({ paused, className = '' }) => (
    <span aria-hidden className={`list-playing-bars ${paused ? 'is-paused' : ''} ${className}`}><i /><i /><i /></span>
);

export const SectionTitle: React.FC<{ title: string; subtitle?: string; onMore?: () => void; moreLabel?: string }> = ({ title, subtitle, onMore, moreLabel }) => (
    <div className="flex items-end gap-2 px-4 pb-3 pt-7">
        <div className="min-w-0 flex-1">
            <h2 className="truncate text-[21px] font-bold leading-tight">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-[12.5px] opacity-55">{subtitle}</p>}
        </div>
        {onMore && (
            <button type="button" onClick={onMore} aria-label={moreLabel} className="phone-pressable -mr-1 flex h-8 items-center rounded-full px-2 text-[13px] opacity-60">
                <ChevronRight size={20} />
            </button>
        )}
    </div>
);

/**
 * 可以收起的一段：标题一行就是开关（右边一个会转的箭头），默认收着，点开时内容往下展开。
 * 听歌总结、常听歌手、常听的歌用它：主页往下翻先看到推荐，想看统计再点开。
 */
export const FoldSection: React.FC<{ title: string; subtitle?: string; children: React.ReactNode; defaultOpen?: boolean; id?: string }> = ({
    title, subtitle, children, defaultOpen = false, id,
}) => {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <section data-list-fold={id}>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(value => !value)}
                className="flex w-full items-end gap-2 px-4 pb-3 pt-7 text-left [-webkit-tap-highlight-color:transparent]"
            >
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[21px] font-bold leading-tight">{title}</span>
                    {subtitle && <span className="mt-0.5 block truncate text-[12.5px] opacity-55">{subtitle}</span>}
                </span>
                <motion.span
                    aria-hidden
                    className="mb-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)]"
                    animate={{ rotate: open ? 180 : 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                >
                    <ChevronDown size={18} className="opacity-70" />
                </motion.span>
            </button>
            <AnimatePresence initial={false}>
                {open && (
                    <motion.div
                        key="body"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ height: { type: 'spring', stiffness: 300, damping: 34 }, opacity: { duration: 0.2 } }}
                        className="overflow-hidden"
                    >
                        {children}
                    </motion.div>
                )}
            </AnimatePresence>
        </section>
    );
};

/** 横着滚的一排，左右各留 16px，松手时吸到一张卡的边上。 */
export const HScroll: React.FC<{ children: React.ReactNode; gap?: number; label?: string }> = ({ children, gap = 12, label }) => (
    <div role="list" aria-label={label} className="phone-hscroll flex overflow-x-auto px-4 pb-1" style={{ gap }}>
        {children}
    </div>
);

/** 一首歌：封面加两行字，点了从这一排里的这首放起。 */
export const SongTile: React.FC<{ song: SongResult; size: number; onPlay: () => void; caption?: string }> = ({ song, size, onPlay, caption }) => {
    const state = usePlayingState(song);
    return (
        <button type="button" role="listitem" onClick={onPlay} className="phone-pressable block shrink-0 text-left" style={{ width: size }}>
            <span className="relative block overflow-hidden rounded-[14px] shadow-[0_8px_20px_-8px_rgba(0,0,0,0.35)]" style={{ width: size, height: size }}>
                <ListCover url={getSongCoverUrl(song)} size={size} className="h-full w-full !rounded-[14px]" />
                {state && (
                    <span className="absolute inset-0 grid place-items-center bg-black/30 text-white">
                        <PlayingBars paused={state === 'paused'} className="!h-6 !w-6" />
                    </span>
                )}
            </span>
            <span className="mt-2 block truncate text-[13.5px] font-medium leading-5">{formatSongName(song)}</span>
            <span className="block truncate text-[12px] leading-4 opacity-55">{caption ?? getSongArtistLabel(song)}</span>
        </button>
    );
};

/** 推荐歌单的封面：取前四首不同的封面拼成四宫格（不够四张时用第一张铺满）。 */
export const MixMosaic: React.FC<{ songs: readonly SongResult[]; size: number; className?: string }> = ({ songs, size, className = '' }) => {
    const covers: string[] = [];
    for (const song of songs) {
        const url = getSongCoverUrl(song);
        if (url && !covers.includes(url)) covers.push(url);
        if (covers.length === 4) break;
    }
    if (covers.length < 4) {
        return <ListCover url={covers[0]} size={size} kind="collection" className={`h-full w-full ${className}`} />;
    }
    const half = Math.round(size / 2);
    return (
        <span className={`grid h-full w-full grid-cols-2 grid-rows-2 overflow-hidden ${className}`}>
            {covers.map(url => <ListCover key={url} url={url} size={half} className="h-full w-full !rounded-none" />)}
        </span>
    );
};

/** 推荐歌单卡片的底色：按标题算一个色相，同一张卡每次一样。 */
export const mixGradient = (seed: string): string => {
    let hash = 0;
    for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    // 黄金角散开，相近的标题也拉得开颜色。
    const hue = Math.round((hash % 1000) * 137.508) % 360;
    return `linear-gradient(160deg, hsl(${hue} 58% 46%) 0%, hsl(${(hue + 38) % 360} 62% 30%) 100%)`;
};

/** 圆形的播放键（卡片右下角）。 */
export const RoundPlay: React.FC<{ label: string; onClick: (event: React.MouseEvent) => void; size?: number }> = ({ label, onClick, size = 40 }) => (
    <span
        role="button"
        tabIndex={0}
        aria-label={label}
        onClick={event => {
            event.stopPropagation();
            onClick(event);
        }}
        onKeyDown={event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            onClick(event as unknown as React.MouseEvent);
        }}
        className="phone-pressable grid shrink-0 place-items-center rounded-full bg-white text-black shadow-[0_6px_16px_rgba(0,0,0,0.3)]"
        style={{ width: size, height: size }}
    >
        <Play size={Math.round(size * 0.45)} fill="currentColor" className="translate-x-px" />
    </span>
);
