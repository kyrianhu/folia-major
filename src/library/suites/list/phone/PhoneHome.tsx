import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, EyeOff, Loader2 } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import type { SongResult } from '../../../../types';
import { useReducedMotionFor } from '../../../../hooks/useReducedMotionFor';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { useSafeAreaStore } from '../../../../services/androidSystemBars';
import { useHiddenHomeSongsStore } from '../../../../stores/useHiddenHomeSongsStore';
import { setStatusMessage } from '../../../../stores/useStatusMessageStore';
import { formatSongName } from '../../../../utils/songNameFormatter';
import ListCover from '../ListCover';
import { LIST_TITLEBAR_GUTTER } from '../ListPageHeader';
import { LIST_CONTENT_STYLE } from '../listLayout';
import { useListShellStore } from '../listShellStore';
import { useLikedShelf, useMineEntries, useMineProgress } from '../mine/useMineData';
import PhoneForYou, { listedMixes } from './PhoneForYou';
import PhoneLikedCard from './PhoneLikedCard';
import PhoneMixPage from './PhoneMixPage';
import { sharedAxisX } from './phoneMotion';
import { useListenHome } from './useListenHome';

// src/library/suites/list/phone/PhoneHome.tsx
// 手机的「主页」页签。上下两段：第一段一整屏是「我的喜欢」那一大块；第二段是推荐和总结（PhoneForYou），比屏幕高，在里面照常滚。
// 停在两段之间时会弹到一段上（useTwoStopScroll）。原来用 CSS scroll-snap（mandatory + always），可它把第二段里的惯性也掐掉了：
// 手一离开屏幕就停（用的人说「松手动画立即停下」）。现在滚动全交给系统，惯性照常走完，只在停下来的时候看一眼。
// 点开一份推荐歌单时整页滑进来（PhoneMixPage），下面这两段不卸载，退回来时还在原来滚到的地方。

/** 往哪个方向滚过第一段的这么多（比例），松手就弹到那一头。 */
const SNAP_THRESHOLD = 0.18;

/**
 * 两段之间不悬停：手指离开、惯性也走完（scrollend；没有它的 WebView 退回「140ms 没再滚」）以后，若停在第一段和第二段开头之间，
 * 就顺着这一下滚的方向弹到一头（滚过一点点不算，弹回原处）。从第一段甩下去的那一下停在第二段开头（像翻一页），
 * 不冲进第二段里；第二段里面的滚动和惯性完全不管。自己发起的弹回动画被打断时（scrollend 落在半路）接着弹，不重新判方向。
 */
const useTwoStopScroll = (scroller: React.RefObject<HTMLDivElement | null>, first: React.RefObject<HTMLElement | null>): void => {
    useEffect(() => {
        const element = scroller.current;
        if (!element) return undefined;
        const supportsScrollEnd = 'onscrollend' in window;
        let cachedFirstHeight = first.current?.offsetHeight ?? element.clientHeight;
        const firstHeight = () => cachedFirstHeight || element.clientHeight;
        const resizeObserver = typeof ResizeObserver === 'function'
            ? new ResizeObserver(() => {
                cachedFirstHeight = first.current?.offsetHeight ?? element.clientHeight;
            })
            : null;
        if (first.current) resizeObserver?.observe(first.current);
        let touching = false;
        let startTop = element.scrollTop;
        let fromFirst = false;
        /** 自己正弹往的位置；到了或被手指接管时清掉。 */
        let animatingTo: number | null = null;
        let idleTimer = 0;
        /** 被打断后接着弹的次数：只补一次，免得目标够不着（内容变矮了）时来回弹。 */
        let retries = 0;
        const setGliding = (active: boolean) => {
            if (active) element.dataset.phoneGliding = 'true';
            else delete element.dataset.phoneGliding;
        };
        const glide = (wanted: number) => {
            const target = Math.max(0, Math.min(wanted, element.scrollHeight - element.clientHeight));
            animatingTo = target;
            startTop = target;
            setGliding(true);
            element.scrollTo({ top: target, behavior: 'smooth' });
        };
        const settle = () => {
            window.clearTimeout(idleTimer);
            idleTimer = 0;
            if (touching) return;
            const top = element.scrollTop;
            if (animatingTo !== null) {
                if (Math.abs(top - animatingTo) <= 2 || retries >= 1) {
                    animatingTo = null;
                    retries = 0;
                    startTop = top;
                    setGliding(false);
                } else {
                    retries += 1;
                    glide(animatingTo);
                }
                return;
            }
            setGliding(false);
            fromFirst = false;
            const height = firstHeight();
            if (top <= 1 || top >= height - 1) {
                startTop = top;
                return;
            }
            const goingDown = top >= startTop;
            const travelled = Math.abs(top - startTop) / height;
            glide(travelled < SNAP_THRESHOLD ? (goingDown ? 0 : height) : (goingDown ? height : 0));
        };
        const onTouchStart = () => {
            touching = true;
            animatingTo = null;
            setGliding(false);
            retries = 0;
            window.clearTimeout(idleTimer);
            idleTimer = 0;
            cachedFirstHeight = first.current?.offsetHeight ?? element.clientHeight;
            const height = firstHeight();
            startTop = Math.min(element.scrollTop, height);
            fromFirst = element.scrollTop < height - 1;
        };
        const onTouchEnd = () => {
            touching = false;
            // 有 scrollend 时等它（这一下滚过的话惯性走完它才来）；没有时靠计时。
            if (!supportsScrollEnd) idleTimer = window.setTimeout(settle, 140);
        };
        const onScroll = () => {
            if (touching || animatingTo !== null) return;
            // 从第一段甩下来、越过了第二段的开头：停在开头（scrollTo 会截住惯性）。
            if (fromFirst && element.scrollTop > firstHeight()) {
                fromFirst = false;
                glide(firstHeight());
                return;
            }
            if (!supportsScrollEnd && idleTimer) {
                window.clearTimeout(idleTimer);
                idleTimer = window.setTimeout(settle, 140);
            }
        };
        element.addEventListener('touchstart', onTouchStart, { passive: true });
        element.addEventListener('touchend', onTouchEnd, { passive: true });
        element.addEventListener('touchcancel', onTouchEnd, { passive: true });
        element.addEventListener('scroll', onScroll, { passive: true });
        element.addEventListener('scrollend', settle);
        return () => {
            window.clearTimeout(idleTimer);
            setGliding(false);
            resizeObserver?.disconnect();
            element.removeEventListener('touchstart', onTouchStart);
            element.removeEventListener('touchend', onTouchEnd);
            element.removeEventListener('touchcancel', onTouchEnd);
            element.removeEventListener('scroll', onScroll);
            element.removeEventListener('scrollend', settle);
        };
    }, [scroller, first]);
};

const PhoneHome: React.FC<LibraryHomeSurfaceProps> = (props) => {
    const { account, playback, isInteractive } = props;
    const { t, i18n } = useTranslation();
    const reduced = useReducedMotionFor('uiMicroMotion');
    const entries = useMineEntries();
    const liked = useLikedShelf(account, entries, playback);
    const { isReading, naming, matching } = useMineProgress();
    const listen = useListenHome(entries);
    const mixId = useListShellStore(state => state.homeMix);
    const setMix = useListShellStore(state => state.setHomeMix);
    const mix = useMemo(() => (listen && mixId ? listedMixes(listen).find(candidate => candidate.id === mixId) ?? null : null), [listen, mixId]);
    const hideHomeSong = useHiddenHomeSongsStore(state => state.hideSong);
    const safeBottom = useSafeAreaStore(state => state.bottom);
    const [pendingRemoveSong, setPendingRemoveSong] = useState<SongResult | null>(null);

    // 返回键优先关闭长按移除弹窗，避免直接退到后台。
    useEffect(() => {
        if (!pendingRemoveSong) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            setPendingRemoveSong(null);
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [pendingRemoveSong]);

    const scrollerRef = useRef<HTMLDivElement>(null);
    const firstRef = useRef<HTMLElement>(null);
    useTwoStopScroll(scrollerRef, firstRef);

    const today = new Intl.DateTimeFormat(i18n.language, { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date());
    const busy = isReading || Boolean(naming) || Boolean(matching);

    return (
        <div
            data-library-home="list"
            data-list-phone-home
            data-ponder-page-scope="none"
            inert={!isInteractive || undefined}
            className={`fixed right-0 top-0 overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            <div ref={scrollerRef} className="phone-snap h-full overflow-y-auto" aria-hidden={mix ? true : undefined} data-list-phone-snap>
                <section ref={firstRef} className="flex h-full flex-col" style={{ paddingBottom: 'calc(var(--list-scroll-pad, 0px) - 4px)' }}>
                    <header className="flex shrink-0 items-end gap-2 px-5 pb-3">
                        <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 truncate text-[12.5px] font-semibold uppercase tracking-wide opacity-50">
                                {busy && <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden />}
                                <span className="truncate">{busy ? t('libraryList.reading') : today}</span>
                            </p>
                            <h1 className="truncate text-[28px] font-bold leading-tight tracking-[-0.025em]" data-list-title>{t('libraryList.phoneHome')}</h1>
                        </div>
                    </header>
                    <div className="min-h-0 flex-1 px-3">
                        <PhoneLikedCard liked={liked} onSongLongPress={setPendingRemoveSong} />
                    </div>
                    <p className="flex shrink-0 items-center justify-center gap-1 pt-2 text-[12px] opacity-45" aria-hidden>
                        <ChevronDown size={14} />{t('libraryList.forYou')}
                    </p>
                </section>
                <section className="phone-scroll min-h-full">
                    <PhoneForYou home={listen} playback={playback} onOpenMix={setMix} onSongLongPress={setPendingRemoveSong} />
                </section>
            </div>
            <AnimatePresence custom={1}>
                {mix && (
                    <motion.div
                        key={mix.id}
                        custom={1}
                        variants={sharedAxisX(reduced)}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className="absolute inset-0 z-10"
                        style={{ backgroundColor: 'var(--bg-color)' }}
                    >
                        <PhoneMixPage mix={mix} playback={playback} onBack={() => setMix(null)} />
                    </motion.div>
                )}
            </AnimatePresence>
            <AnimatePresence>
                {pendingRemoveSong && (
                    <motion.div
                        key="home-song-action-sheet"
                        data-folia-themed-overlay="true"
                        className="fixed inset-0 z-[220] flex items-end justify-center bg-black/48"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: reduced ? 0 : 0.18 }}
                        onClick={() => setPendingRemoveSong(null)}
                    >
                        <motion.div
                            role="dialog"
                            aria-modal="true"
                            aria-label={t('libraryList.removeFromHome')}
                            className="w-full overflow-hidden rounded-t-[28px] border-t border-[var(--ph-border)] bg-[var(--ph-sheet)] px-5 pt-2.5 shadow-[0_-16px_48px_rgba(0,0,0,0.36)]"
                            style={{ paddingBottom: Math.max(18, safeBottom + 16), color: 'var(--text-primary)' }}
                            initial={{ y: '100%' }}
                            animate={{ y: 0 }}
                            exit={{ y: '100%' }}
                            transition={{ duration: reduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
                            onClick={event => event.stopPropagation()}
                        >
                            <div className="ph-sheet-handle mx-auto mb-3.5" />
                            <div className="mb-4 flex items-center gap-3 rounded-2xl bg-[var(--ph-surface)] p-3">
                                <ListCover url={getSongCoverUrl(pendingRemoveSong)} size={48} className="h-12 w-12 shrink-0 !rounded-xl" />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-[15px] font-semibold">{formatSongName(pendingRemoveSong)}</p>
                                    <p className="truncate text-[12.5px] opacity-60">{getSongArtistLabel(pendingRemoveSong)}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                data-home-song-remove
                                onClick={() => {
                                    hideHomeSong(pendingRemoveSong);
                                    setPendingRemoveSong(null);
                                    setStatusMessage({ type: 'info', text: t('libraryList.removedFromHome') });
                                }}
                                className="ph-press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-red-500/15 text-[15px] font-semibold text-red-500"
                            >
                                <EyeOff size={18} />
                                {t('libraryList.removeFromHome')}
                            </button>
                            <button
                                type="button"
                                onClick={() => setPendingRemoveSong(null)}
                                className="ph-press mt-2.5 flex h-11 w-full items-center justify-center rounded-full bg-[var(--ph-surface-strong)] text-[14.5px] font-semibold opacity-85"
                            >
                                {t('common.cancel')}
                            </button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default PhoneHome;
