import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Heart, Play, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SongResult } from '../../../../types';
import { PlayerState } from '../../../../types';
import { platformMarkOf } from '../../../../components/login/PlatformMark';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { selectDisplayPlayerState, selectDisplaySong, usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import ListCover from '../ListCover';
import { SourceIcon } from './ListVersionMarks';

// src/library/suites/list/mine/ListLikedShelf.tsx
// 「我的喜欢」：一整块带平台颜色的面板，上面一排平台记号切换，下面是横着滚的封面。点封面就从那首放起。
// 布局的主意来自 LIZI 的同名面板（用的人指定要的），这里是重写的。只画看得见的那几张：喜欢几千首也不卡。

export const ALL_LIKED = '';

export type ShelfSource = { id: string; label: string; count: number; signedOut: boolean; isLoading: boolean };
export type ShelfItem = { id: string; song: SongResult; keys: readonly string[]; matches: (query: string) => boolean };

type ListLikedShelfProps = {
    sources: readonly ShelfSource[];
    selected: string;
    onSelect: (source: string, pressed: HTMLElement) => void;
    items: readonly ShelfItem[];
    emptyText: string;
    onPlay: (item: ShelfItem, items: readonly ShelfItem[]) => void;
};

/** 不属于哪个平台的（全部、本地、音乐服务器）：一个固定的玫红。主题的强调色可能是白的，白字就看不见了。 */
const MIXED_COLOR = '#b8405f';
const GAP = 18;
const OVERSCAN = 3;

const ShelfCard: React.FC<{ item: ShelfItem; size: number; onPlay: () => void }> = ({ item, size, onPlay }) => {
    const { t } = useTranslation();
    const isCurrent = usePlaybackStore(state => {
        const playing = selectDisplaySong(state);
        return Boolean(playing && item.keys.includes(getPlaybackSongKey(playing)));
    });
    const isPaused = usePlaybackStore(state => isCurrent && selectDisplayPlayerState(state) !== PlayerState.PLAYING);
    return (
        <button
            type="button"
            onClick={onPlay}
            data-list-shelf-card={item.id}
            aria-label={`${t('search.playTrack')} ${item.song.name}`}
            className="group/card block text-left focus-visible:outline-none"
            style={{ width: size }}
        >
            <span className="relative block overflow-hidden rounded-xl shadow-[0_8px_22px_rgba(0,0,0,0.28)] ring-white/90 transition-transform duration-300 group-hover/card:-translate-y-1 group-focus-visible/card:ring-2 motion-reduce:transform-none" style={{ width: size, height: size }}>
                <ListCover url={getSongCoverUrl(item.song)} size={size} className="list-shelf-cover h-full w-full !rounded-xl" />
                <span className={`absolute inset-0 grid place-items-center bg-black/30 transition-opacity ${isCurrent ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100'}`}>
                    {isCurrent
                        ? <span aria-hidden className={`list-playing-bars ${isPaused ? 'is-paused' : ''} !h-7 !w-7 text-white`}><i /><i /><i /></span>
                        : <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-black shadow-lg"><Play size={19} fill="currentColor" className="translate-x-px" /></span>}
                </span>
            </span>
            <span className="mt-2 block truncate text-[13px] font-medium leading-5 text-white">{item.song.name}</span>
            <span className="block truncate text-[12px] leading-4 text-white/65">{getSongArtistLabel(item.song)}</span>
        </button>
    );
};

/** 面板的颜色：选中平台的颜色压暗做底，文字永远是白的，所以浅色的平台要多压一些。 */
const panelBackground = (color: string): string => (
    `radial-gradient(90% 150% at 78% 8%, color-mix(in srgb, ${color} 86%, #fff) 0%, transparent 46%),`
    + `linear-gradient(102deg, color-mix(in srgb, ${color} 42%, #16090e) 0%, color-mix(in srgb, ${color} 70%, #1c0a10) 52%, color-mix(in srgb, ${color} 84%, #14060a) 100%)`
);

const ListLikedShelf: React.FC<ListLikedShelfProps> = ({ sources, selected, onSelect, items, emptyText, onPlay }) => {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const scrollerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [size, setSize] = useState(148);
    const [range, setRange] = useState({ left: 0, width: 1200 });

    const shown = useMemo(() => {
        const wanted = query.trim();
        return wanted ? items.filter(item => item.matches(wanted)) : items;
    }, [items, query]);

    // 封面大小跟窗口高度走：矮窗口里让出地方给下面的表格。
    useEffect(() => {
        const fit = () => setSize(Math.round(Math.min(172, Math.max(96, window.innerHeight * 0.17))));
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);

    useEffect(() => {
        const scroller = scrollerRef.current;
        if (!scroller) return undefined;
        const read = () => setRange(previous => {
            const next = { left: scroller.scrollLeft, width: scroller.clientWidth };
            return previous.left === next.left && previous.width === next.width ? previous : next;
        });
        // 竖着滚滚轮也横着走；到了头就不拦，页面照常。
        const onWheel = (event: WheelEvent) => {
            if (Math.abs(event.deltaX) >= Math.abs(event.deltaY) || event.ctrlKey) return;
            const before = scroller.scrollLeft;
            scroller.scrollLeft += event.deltaY;
            if (scroller.scrollLeft !== before) event.preventDefault();
        };
        read();
        const observer = new ResizeObserver(read);
        observer.observe(scroller);
        scroller.addEventListener('scroll', read, { passive: true });
        scroller.addEventListener('wheel', onWheel, { passive: false });
        return () => {
            observer.disconnect();
            scroller.removeEventListener('scroll', read);
            scroller.removeEventListener('wheel', onWheel);
        };
    }, []);

    // 换了平台、换了筛选词，从头看起。
    useEffect(() => {
        if (scrollerRef.current) scrollerRef.current.scrollLeft = 0;
    }, [selected, query]);
    useEffect(() => {
        if (isSearching) inputRef.current?.focus();
    }, [isSearching]);

    const step = size + GAP;
    const first = Math.max(0, Math.floor(range.left / step) - OVERSCAN);
    const last = Math.min(shown.length, Math.ceil((range.left + range.width) / step) + OVERSCAN);
    const totalWidth = Math.max(0, shown.length * step - GAP);
    const canLeft = range.left > 2;
    const canRight = range.left + range.width < totalWidth - 2;
    const page = (direction: -1 | 1) => scrollerRef.current?.scrollBy({ left: direction * Math.max(step, range.width - step), behavior: 'smooth' });
    const closeSearch = () => {
        setIsSearching(false);
        setQuery('');
    };
    const color = selected === ALL_LIKED || selected === 'local' || selected === 'navidrome'
        ? MIXED_COLOR
        : platformMarkOf(selected, sources.find(source => source.id === selected)?.label).color;

    return (
        <section
            aria-label={t('libraryList.liked')}
            data-list-shelf={selected || 'all'}
            className="list-shelf relative mx-5 shrink-0 overflow-hidden rounded-[22px] text-white"
            style={{ background: panelBackground(color) }}
        >
            <div className="grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-3 px-5">
                <h2 className="truncate text-[20px] font-bold">{t('libraryList.liked')}</h2>
                <div role="tablist" aria-label={t('libraryList.liked')} className="flex items-center gap-1.5">
                    {[{ id: ALL_LIKED, label: t('libraryList.allSources'), count: 1, signedOut: false, isLoading: false }, ...sources].map(source => {
                        const isSelected = source.id === selected;
                        const label = source.signedOut ? `${source.label} · ${t('libraryList.statusSignedOut')}` : source.label;
                        return (
                            <button
                                key={source.id || 'all'}
                                type="button"
                                role="tab"
                                aria-selected={isSelected}
                                aria-label={label}
                                title={label}
                                data-list-shelf-source={source.id || 'all'}
                                onClick={event => onSelect(source.id, event.currentTarget)}
                                className={`grid h-9 w-9 place-items-center rounded-[11px] transition ${
                                    isSelected
                                        ? 'bg-white/25 ring-2 ring-white'
                                        : `bg-black/15 hover:bg-white/20 ${source.signedOut || source.count === 0 ? 'opacity-40 hover:opacity-80' : 'opacity-80 hover:opacity-100'}`
                                }`}
                            >
                                {source.id === ALL_LIKED
                                    ? <Heart size={17} fill="currentColor" aria-hidden />
                                    : <SourceIcon source={source.id} label={source.label} size={21} />}
                            </button>
                        );
                    })}
                </div>
                <div className="flex min-w-0 justify-end">
                    {isSearching ? (
                        <label className="flex h-9 w-full max-w-56 items-center gap-2 rounded-full bg-black/20 px-3">
                            <Search size={15} className="shrink-0 opacity-70" aria-hidden />
                            <input
                                ref={inputRef}
                                value={query}
                                onChange={event => setQuery(event.target.value)}
                                onKeyDown={event => {
                                    if (event.key !== 'Escape') return;
                                    event.stopPropagation();
                                    closeSearch();
                                }}
                                placeholder={t('libraryList.filterLiked')}
                                aria-label={t('libraryList.filterLiked')}
                                data-list-shelf-filter
                                className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-white/55"
                            />
                            <button type="button" aria-label={t('libraryList.clearFilter')} title={t('libraryList.clearFilter')} onClick={closeSearch} className="opacity-70 hover:opacity-100"><X size={15} /></button>
                        </label>
                    ) : (
                        <button
                            type="button"
                            aria-label={t('libraryList.filterLiked')}
                            title={t('libraryList.filterLiked')}
                            data-list-shelf-search
                            onClick={() => setIsSearching(true)}
                            className="grid h-9 w-9 place-items-center rounded-full opacity-80 hover:bg-white/15 hover:opacity-100"
                        >
                            <Search size={17} />
                        </button>
                    )}
                </div>
            </div>
            <div className="group/shelf relative mx-2 mb-2 rounded-[16px] border border-white/15 bg-white/[0.07] py-3.5">
                <div ref={scrollerRef} className="list-shelf-scroll overflow-x-auto overflow-y-hidden px-4" style={{ height: size + 52 }}>
                    <div className="relative" style={{ width: totalWidth, height: size + 48 }}>
                        {shown.slice(first, last).map((item, index) => (
                            <div key={item.id} className="absolute top-1" style={{ left: (first + index) * step }}>
                                <ShelfCard item={item} size={size} onPlay={() => onPlay(item, shown)} />
                            </div>
                        ))}
                    </div>
                </div>
                {shown.length === 0 && (
                    <p className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-[13px] text-white/75" data-list-shelf-empty>
                        {query.trim() ? t('home.gridSearchNoResults') : emptyText}
                    </p>
                )}
                {canLeft && (
                    <button type="button" aria-label={t('libraryList.scrollBack')} onClick={() => page(-1)} className="absolute left-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 opacity-0 transition hover:bg-black/65 focus-visible:opacity-100 group-hover/shelf:opacity-100"><ChevronLeft size={19} /></button>
                )}
                {canRight && (
                    <button type="button" aria-label={t('libraryList.scrollOn')} onClick={() => page(1)} className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 opacity-0 transition hover:bg-black/65 focus-visible:opacity-100 group-hover/shelf:opacity-100"><ChevronRight size={19} /></button>
                )}
            </div>
        </section>
    );
};

export default ListLikedShelf;
