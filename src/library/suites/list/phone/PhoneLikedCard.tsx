import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Play, RefreshCw, Search, Shuffle, X } from 'lucide-react';
import { triggerLightHaptic } from '../../../../components/phone-player/phonePlayerMotion';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import type { SongResult } from '../../../../types';
import { useLongPress } from '../../../../hooks/useLongPress';
import { useAppViewStore } from '../../../../stores/useAppViewStore';
import { isSongHiddenOnHome, useHiddenHomeSongsStore } from '../../../../stores/useHiddenHomeSongsStore';
import { usePhoneDockStore } from '../../../../stores/usePhoneDockStore';
import { usePhoneHomeSettingsStore } from '../../../../stores/usePhoneHomeSettingsStore';
import { extractColors } from '../../../../utils/colorExtractor';
import { getSizedCoverUrl } from '../../../../utils/coverUrl';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';
import { panelBackground, shelfColor, type ShelfItem } from '../mine/ListLikedShelf';
import ShelfSourceChips from '../mine/ShelfSourceChips';
import type { useLikedShelf } from '../mine/useMineData';
import { PlayingBars, usePlayingState } from './PhoneParts';

// src/library/suites/list/phone/PhoneLikedCard.tsx
// 主页第一屏的那一大块「我的喜欢」：带平台颜色的面板铺满一屏，上面是平台名字的小胶囊，中间是横着滑、居中吸附的大封面，
// 底下是播放全部 / 随机播放。封面大小跟着面板的高度算；只画看得见的那几张，喜欢几千首也不卡。

const GAP = 16;
const OVERSCAN = 2;
const COVER_COLOR_CACHE_LIMIT = 128;
const coverColorCache = new Map<string, string>();

const getLocalDateKey = (): string => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const hashSeed = (text: string): number => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
};

/** 按「本地日期 + 手动换一批次数」做确定性每日轮换排序，每天自动换一批，点击换一批按钮立即切换。 */
const rotateItemsForDay = (items: readonly ShelfItem[], seedKey: string): ShelfItem[] => {
    if (items.length <= 1) return [...items];
    return [...items]
        .map(item => ({ item, score: hashSeed(`${seedKey}:${item.id}`) }))
        .sort((a, b) => a.score - b.score)
        .map(entry => entry.item);
};

const cacheCoverColor = (key: string, color: string): void => {
    coverColorCache.delete(key);
    coverColorCache.set(key, color);
    if (coverColorCache.size > COVER_COLOR_CACHE_LIMIT) {
        const oldest = coverColorCache.keys().next().value;
        if (oldest) coverColorCache.delete(oldest);
    }
};

type Liked = ReturnType<typeof useLikedShelf>;

const BigCover: React.FC<{ item: ShelfItem; size: number; onPlay: () => void; onLongPress?: () => void }> = ({ item, size, onPlay, onLongPress }) => {
    const { t } = useTranslation();
    const state = usePlayingState(item.song);
    const longPress = useLongPress(onLongPress);
    return (
        <button
            type="button"
            onClick={onPlay}
            {...longPress}
            data-list-shelf-card={item.id}
            aria-label={`${t('search.playTrack')} ${item.song.name}`}
            className="phone-pressable block select-none text-left"
            style={{ width: size }}
        >
            <span className="relative block overflow-hidden rounded-[18px] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.42)]" style={{ width: size, height: size }}>
                <ListCover url={getSongCoverUrl(item.song)} size={size} className="list-shelf-cover h-full w-full !rounded-[18px]" />
                {state && (
                    <span className="absolute inset-0 grid place-items-center bg-black/30">
                        <PlayingBars paused={state === 'paused'} className="!h-9 !w-9 text-white" />
                    </span>
                )}
            </span>
            <span className="mt-3 block truncate text-[16px] font-semibold leading-6">{formatSongName(item.song)}</span>
            <span className="block truncate text-[13px] leading-5 text-white/65">{getSongArtistLabel(item.song)}</span>
        </button>
    );
};

const PhoneLikedCard: React.FC<{ liked: Liked; onSongLongPress?: (song: SongResult) => void }> = ({ liked, onSongLongPress }) => {
    const { t } = useTranslation();
    const { sources, selected, select, items, play, emptyText } = liked;
    const hiddenSongs = useHiddenHomeSongsStore(state => state.hidden);
    const scrollerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const pointerActiveRef = useRef(false);
    const lastInteractionRef = useRef(0);
    const [box, setBox] = useState({ width: 360, height: 360 });
    const [left, setLeft] = useState(0);
    const [query, setQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [batchOffset, setBatchOffset] = useState(0);
    const [dateKey, setDateKey] = useState(getLocalDateKey);
    const isHomeActive = useAppViewStore(state => state.view === 'home');
    const isHomeTabActive = usePhoneDockStore(state => state.activeTab === 'home');
    const autoScrollSeconds = usePhoneHomeSettingsStore(state => state.likedAutoScrollSeconds);

    // 跨天回到前台时自动刷新当天轮换种子，确保主页展示歌曲每天换一批。
    useEffect(() => {
        const refreshDay = () => {
            const next = getLocalDateKey();
            setDateKey(current => (current === next ? current : next));
        };
        const onVisible = () => {
            if (document.visibilityState === 'visible') refreshDay();
        };
        document.addEventListener('visibilitychange', onVisible);
        const timer = window.setInterval(refreshDay, 60_000 * 15);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.clearInterval(timer);
        };
    }, []);

    const shown = useMemo(() => {
        const visible = items.filter(item => !isSongHiddenOnHome(hiddenSongs, item.song));
        const wanted = query.trim();
        if (wanted) return visible.filter(item => item.matches(wanted));
        return rotateItemsForDay(visible, `${dateKey}:${selected}:${batchOffset}`);
    }, [batchOffset, dateKey, hiddenSongs, items, query, selected]);

    useEffect(() => {
        const scroller = scrollerRef.current;
        if (!scroller) return undefined;
        const read = () => setBox(previous => (previous.width === scroller.clientWidth && previous.height === scroller.clientHeight
            ? previous
            : { width: scroller.clientWidth, height: scroller.clientHeight }));
        // 一帧最多读一次，滑动时不至于每个 scroll 事件都重渲染。
        let frame = 0;
        const onScroll = () => {
            if (frame) return;
            frame = window.requestAnimationFrame(() => {
                frame = 0;
                setLeft(scroller.scrollLeft);
            });
        };
        read();
        const observer = new ResizeObserver(read);
        observer.observe(scroller);
        scroller.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            observer.disconnect();
            scroller.removeEventListener('scroll', onScroll);
            if (frame) window.cancelAnimationFrame(frame);
        };
    }, []);
    // 换了平台、换了筛选词或手动换一批，从头看起。
    useEffect(() => {
        if (scrollerRef.current) scrollerRef.current.scrollLeft = 0;
        setLeft(0);
    }, [selected, query, batchOffset]);
    useEffect(() => {
        if (isSearching) inputRef.current?.focus();
    }, [isSearching]);

    // 封面：宽的 68%，又不能高到盖住下面两行字（字约 56px）。
    const size = Math.max(120, Math.round(Math.min(box.width * 0.68, box.height - 64)));
    const step = size + GAP;

    // 按「设置 → 主页 → 我的喜欢自动右划间隔」（默认 5 秒，0 为关闭）自动向右平滑轮播下一首；
    // 用户手动滑动 / 搜索 / 离开主页或切到后台时自动暂停，避免与手指打架或浪费电量。
    useEffect(() => {
        const intervalMs = autoScrollSeconds * 1000;
        if (intervalMs <= 0 || shown.length <= 1 || isSearching || !isHomeActive || !isHomeTabActive) return undefined;
        let timer = 0;
        const schedule = (delay = intervalMs) => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                const scroller = scrollerRef.current;
                if (!scroller || document.visibilityState !== 'visible') {
                    schedule(intervalMs);
                    return;
                }
                const sinceInteract = performance.now() - lastInteractionRef.current;
                if (pointerActiveRef.current || sinceInteract < intervalMs - 120) {
                    schedule(Math.max(400, intervalMs - sinceInteract));
                    return;
                }
                const currentIndex = Math.max(0, Math.min(shown.length - 1, Math.round(scroller.scrollLeft / step)));
                const nextIndex = (currentIndex + 1) % shown.length;
                scroller.scrollTo({ left: nextIndex * step, behavior: 'smooth' });
                schedule(intervalMs);
            }, delay);
        };
        schedule(intervalMs);
        const onVisibility = () => {
            if (document.visibilityState === 'visible') schedule(intervalMs);
            else window.clearTimeout(timer);
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [autoScrollSeconds, isHomeActive, isHomeTabActive, isSearching, shown.length, step]);
    const inset = Math.max(16, Math.round((box.width - size) / 2));
    const first = Math.max(0, Math.floor((left - inset) / step) - OVERSCAN);
    const last = Math.min(shown.length, Math.ceil((left + box.width) / step) + OVERSCAN);
    const totalWidth = inset * 2 + Math.max(0, shown.length * step - GAP);
    const fallbackColor = shelfColor(selected, sources);
    const activeIndex = shown.length > 0 ? Math.max(0, Math.min(shown.length - 1, Math.round(left / step))) : -1;
    const activeCover = activeIndex >= 0 ? getSongCoverUrl(shown[activeIndex].song) : null;
    const activeSizedCover = activeCover ? getSizedCoverUrl(activeCover, 120) : null;

    // 随当前居中展示的封面动态提取主题色，双层交叉淡入避免直接切换渐变生硬闪烁。
    const [coverAccent, setCoverAccent] = useState<string | null>(() => (
        activeSizedCover ? coverColorCache.get(activeSizedCover) ?? null : null
    ));
    useEffect(() => {
        if (!activeSizedCover) {
            setCoverAccent(null);
            return undefined;
        }
        const cached = coverColorCache.get(activeSizedCover);
        if (cached) {
            setCoverAccent(cached);
            return undefined;
        }
        let cancelled = false;
        const timer = window.setTimeout(() => {
            void extractColors(activeSizedCover, 3).then(colors => {
                if (cancelled) return;
                const picked = colors[0] ?? null;
                if (picked) {
                    cacheCoverColor(activeSizedCover, picked);
                    setCoverAccent(picked);
                } else {
                    setCoverAccent(null);
                }
            }).catch(() => {
                if (!cancelled) setCoverAccent(null);
            });
        }, 70);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [activeSizedCover]);

    const color = coverAccent ?? fallbackColor;
    const [gradientLayers, setGradientLayers] = useState(() => ({ base: color, next: color, seq: 0 }));
    useEffect(() => {
        setGradientLayers(prev => (prev.next === color ? prev : { base: prev.next, next: color, seq: prev.seq + 1 }));
    }, [color]);

    const count = shown.length;
    const closeSearch = () => {
        setIsSearching(false);
        setQuery('');
    };

    return (
        <section
            aria-label={t('libraryList.liked')}
            data-list-shelf={selected || 'all'}
            data-list-phone-liked
            className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-[24px] text-white shadow-[0_14px_32px_-16px_rgba(0,0,0,0.48)]"
            style={{ background: panelBackground(gradientLayers.base) }}
        >
            {/* GPU 合成交叉淡入渐变层：封面切换时丝滑过渡，不触发布局重排 */}
            <div
                key={gradientLayers.seq}
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                    background: panelBackground(gradientLayers.next),
                    animation: gradientLayers.seq > 0 ? 'phoneLikedBgFade 520ms var(--ph-ease) forwards' : undefined,
                }}
            />
            <div className="relative z-[1] flex shrink-0 items-center gap-2 px-5 pt-4">
                {isSearching ? (
                    <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-black/25 px-3.5">
                        <Search size={16} className="shrink-0 opacity-70" aria-hidden />
                        <input
                            ref={inputRef}
                            value={query}
                            onChange={event => setQuery(event.target.value)}
                            onKeyDown={event => {
                                if (event.key !== 'Escape') return;
                                event.stopPropagation();
                                event.preventDefault();
                                closeSearch();
                            }}
                            placeholder={t('libraryList.filterLiked')}
                            aria-label={t('libraryList.filterLiked')}
                            data-list-shelf-filter
                            className="min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none placeholder:text-white/55"
                        />
                        <button type="button" aria-label={t('libraryList.clearFilter')} onClick={closeSearch} className="opacity-75"><X size={17} /></button>
                    </label>
                ) : (
                    <>
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate text-[22px] font-bold leading-tight">{t('libraryList.liked')}</h2>
                            <p className="text-[12.5px] text-white/65">{t('libraryList.trackCount', { n: count.toLocaleString() })}</p>
                        </div>
                        {count > 1 && (
                            <button
                                type="button"
                                aria-label={t('libraryList.rotateLikedBatch')}
                                title={t('libraryList.rotateLikedBatch')}
                                data-list-shelf-rotate
                                onClick={() => {
                                    triggerLightHaptic(10);
                                    setBatchOffset(value => value + 1);
                                }}
                                className="phone-pressable grid h-10 w-10 place-items-center rounded-full bg-white/[0.14]"
                            >
                                <RefreshCw size={17} />
                            </button>
                        )}
                        <button
                            type="button"
                            aria-label={t('libraryList.filterLiked')}
                            data-list-shelf-search
                            onClick={() => setIsSearching(true)}
                            className="phone-pressable grid h-10 w-10 place-items-center rounded-full bg-white/[0.14]"
                        >
                            <Search size={18} />
                        </button>
                    </>
                )}
            </div>
            <ShelfSourceChips sources={sources} selected={selected} onSelect={select} accent={color} className="relative z-[1] mt-3 shrink-0 px-5" />
            <div className="relative z-[1] mt-4 min-h-0 flex-1">
                <div
                    ref={scrollerRef}
                    className="list-shelf-scroll absolute inset-0 overflow-x-auto overflow-y-hidden"
                    style={{ scrollSnapType: 'x mandatory' }}
                    onTouchStart={() => {
                        pointerActiveRef.current = true;
                        lastInteractionRef.current = performance.now();
                    }}
                    onTouchEnd={() => {
                        pointerActiveRef.current = false;
                        lastInteractionRef.current = performance.now();
                    }}
                    onTouchCancel={() => {
                        pointerActiveRef.current = false;
                        lastInteractionRef.current = performance.now();
                    }}
                    onPointerDown={() => {
                        pointerActiveRef.current = true;
                        lastInteractionRef.current = performance.now();
                    }}
                    onPointerUp={() => {
                        pointerActiveRef.current = false;
                        lastInteractionRef.current = performance.now();
                    }}
                    onPointerCancel={() => {
                        pointerActiveRef.current = false;
                        lastInteractionRef.current = performance.now();
                    }}
                >
                    <div className="relative h-full" style={{ width: totalWidth }}>
                        {shown.slice(first, last).map((item, index) => (
                            <div
                                key={item.id}
                                className="absolute top-0"
                                style={{ left: inset + (first + index) * step, scrollSnapAlign: 'center' }}
                            >
                                <BigCover
                                    item={item}
                                    size={size}
                                    onPlay={() => play(item, shown)}
                                    onLongPress={onSongLongPress ? () => onSongLongPress(item.song) : undefined}
                                />
                            </div>
                        ))}
                    </div>
                </div>
                {shown.length === 0 && (
                    <p className="pointer-events-none absolute inset-0 grid place-items-center px-8 text-center text-[14px] text-white/75" data-list-shelf-empty>
                        {query.trim() ? t('home.gridSearchNoResults') : emptyText}
                    </p>
                )}
            </div>
            <div className="relative z-[1] flex shrink-0 gap-2.5 px-5 pb-5 pt-3">
                <button
                    type="button"
                    disabled={shown.length === 0}
                    onClick={() => play(null, shown)}
                    className="phone-pressable flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white text-[14.5px] font-semibold transition-colors duration-500 disabled:opacity-40"
                    style={{ color: `color-mix(in srgb, ${color} 78%, #1a0a10)` }}
                >
                    <Play size={17} fill="currentColor" />{t('libraryList.playAll')}
                </button>
                <button
                    type="button"
                    disabled={shown.length === 0}
                    onClick={() => play(null, shown, { shuffle: true })}
                    className="phone-pressable flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white/[0.16] text-[14.5px] font-semibold disabled:opacity-40"
                >
                    <Shuffle size={17} />{t('libraryList.shuffle')}
                </button>
            </div>
        </section>
    );
};

export default PhoneLikedCard;
