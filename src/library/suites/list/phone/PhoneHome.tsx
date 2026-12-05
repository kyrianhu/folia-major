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

/**
 * 往哪个方向滚过第一段的这么多（比例），或者快速甩动超过速度阈值才切段；
 * 没滑到位会干脆弹回原界面，防止轻碰误切。
 */
const SNAP_THRESHOLD = 0.28;
const FLICK_VELOCITY_PX_PER_MS = 0.52;
const FLICK_MIN_TRAVEL_RATIO = 0.06;
const SNAP_ANIM_DURATION_MS = 230;

const vibrateSnapHint = (): void => {
    try {
        navigator.vibrate?.(12);
    } catch {
        // 忽略无震动权限或不支持的环境。
    }
};

/**
 * 两段之间不悬停：
 * - 自定义 rAF 四次方丝滑减速曲线（~230ms，比 WebView 原生 smooth 快且更有苹果弹簧收尾感）；
 * - 带有明确阻尼门槛：没拖过 28% 且速度不够甩动阈值，松手直接弹回原段；
 * - 切到另一段时给出轻微震动提示。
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
        let lastTouchTop = element.scrollTop;
        let lastTouchTime = 0;
        let velocityPxPerMs = 0;
        let fromFirst = false;
        let animRafId = 0;
        let idleTimer = 0;

        const setGliding = (active: boolean) => {
            if (active) element.dataset.phoneGliding = 'true';
            else delete element.dataset.phoneGliding;
        };
        const cancelAnim = () => {
            if (animRafId) {
                window.cancelAnimationFrame(animRafId);
                animRafId = 0;
            }
            setGliding(false);
        };
        const animateTo = (wanted: number, crossedSection: boolean) => {
            cancelAnim();
            const target = Math.max(0, Math.min(wanted, element.scrollHeight - element.clientHeight));
            const origin = element.scrollTop;
            const delta = target - origin;
            if (Math.abs(delta) <= 1) {
                element.scrollTop = target;
                startTop = target;
                return;
            }
            if (crossedSection) vibrateSnapHint();
            setGliding(true);
            const startedAt = performance.now();
            const step = (now: number) => {
                const progress = Math.min(1, (now - startedAt) / SNAP_ANIM_DURATION_MS);
                // 四次方强减速缓出：起步迅速、尾段细腻停稳，接近 iOS / Apple Music 吸附手感。
                const eased = 1 - Math.pow(1 - progress, 4);
                element.scrollTop = origin + delta * eased;
                if (progress < 1) {
                    animRafId = window.requestAnimationFrame(step);
                } else {
                    animRafId = 0;
                    element.scrollTop = target;
                    startTop = target;
                    setGliding(false);
                }
            };
            animRafId = window.requestAnimationFrame(step);
        };
        const settle = () => {
            window.clearTimeout(idleTimer);
            idleTimer = 0;
            if (touching || animRafId) return;
            fromFirst = false;
            const top = element.scrollTop;
            const height = firstHeight();
            if (top <= 1 || top >= height - 1) {
                startTop = top;
                return;
            }
            const deltaFromStart = top - startTop;
            const goingDown = deltaFromStart >= 0;
            const travelled = Math.abs(deltaFromStart) / height;
            const strongFlick = Math.abs(velocityPxPerMs) >= FLICK_VELOCITY_PX_PER_MS && travelled >= FLICK_MIN_TRAVEL_RATIO;
            const shouldSwitch = travelled >= SNAP_THRESHOLD || strongFlick;
            const originSection = startTop < height * 0.5 ? 0 : height;
            const targetSection = shouldSwitch ? (goingDown ? height : 0) : originSection;
            animateTo(targetSection, targetSection !== originSection);
        };
        const onTouchStart = () => {
            touching = true;
            cancelAnim();
            window.clearTimeout(idleTimer);
            idleTimer = 0;
            cachedFirstHeight = first.current?.offsetHeight ?? element.clientHeight;
            const height = firstHeight();
            startTop = Math.min(element.scrollTop, height);
            lastTouchTop = element.scrollTop;
            lastTouchTime = performance.now();
            velocityPxPerMs = 0;
            fromFirst = element.scrollTop < height - 1;
        };
        const onTouchMove = () => {
            if (!touching) return;
            const now = performance.now();
            const dt = now - lastTouchTime;
            if (dt > 0) {
                velocityPxPerMs = (element.scrollTop - lastTouchTop) / dt;
                lastTouchTop = element.scrollTop;
                lastTouchTime = now;
            }
        };
        const onTouchEnd = () => {
            touching = false;
            const top = element.scrollTop;
            const height = firstHeight();
            // 停在两段之间时立刻按阻尼与速度判定吸附，不等漫长的系统惯性收尾，响应更跟手。
            if (top > 1 && top < height - 1) {
                settle();
                return;
            }
            if (!supportsScrollEnd) idleTimer = window.setTimeout(settle, 90);
        };
        const onScroll = () => {
            if (touching || animRafId) return;
            // 从第一段甩下来、越过了第二段的开头：立刻干净停在第二段开头并给轻震提示。
            if (fromFirst && element.scrollTop > firstHeight()) {
                fromFirst = false;
                animateTo(firstHeight(), true);
                return;
            }
            if (!supportsScrollEnd && idleTimer) {
                window.clearTimeout(idleTimer);
                idleTimer = window.setTimeout(settle, 90);
            }
        };
        element.addEventListener('touchstart', onTouchStart, { passive: true });
        element.addEventListener('touchmove', onTouchMove, { passive: true });
        element.addEventListener('touchend', onTouchEnd, { passive: true });
        element.addEventListener('touchcancel', onTouchEnd, { passive: true });
        element.addEventListener('scroll', onScroll, { passive: true });
        element.addEventListener('scrollend', settle);
        return () => {
            window.clearTimeout(idleTimer);
            cancelAnim();
            resizeObserver?.disconnect();
            element.removeEventListener('touchstart', onTouchStart);
            element.removeEventListener('touchmove', onTouchMove);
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
                            className="w-full overflow-hidden rounded-t-[28px] border-t border-[var(--ph-border)] px-5 pt-2.5 shadow-[0_-16px_48px_rgba(0,0,0,0.28)]"
                            style={{
                                paddingBottom: Math.max(18, safeBottom + 16),
                                backgroundColor: 'var(--ph-sheet)',
                                color: 'var(--ph-sheet-ink)',
                            }}
                            initial={{ y: '100%' }}
                            animate={{ y: 0 }}
                            exit={{ y: '100%' }}
                            transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 32, mass: 0.9 }}
                            onClick={event => event.stopPropagation()}
                        >
                            <div className="ph-sheet-handle mx-auto mb-3.5" />
                            <div
                                className="mb-4 flex items-center gap-3 rounded-2xl p-3"
                                style={{ backgroundColor: 'var(--ph-surface)' }}
                            >
                                <ListCover url={getSongCoverUrl(pendingRemoveSong)} size={48} className="h-12 w-12 shrink-0 !rounded-xl" />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-[15px] font-semibold">{formatSongName(pendingRemoveSong)}</p>
                                    <p className="truncate text-[12.5px]" style={{ color: 'var(--ph-sheet-muted)' }}>{getSongArtistLabel(pendingRemoveSong)}</p>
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
                                className="ph-press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-red-500 text-[15px] font-semibold text-white"
                            >
                                <EyeOff size={18} />
                                {t('libraryList.removeFromHome')}
                            </button>
                            <button
                                type="button"
                                onClick={() => setPendingRemoveSong(null)}
                                className="ph-press mt-2.5 flex h-11 w-full items-center justify-center rounded-full text-[14.5px] font-semibold"
                                style={{ backgroundColor: 'var(--ph-surface-strong)', color: 'var(--ph-sheet-ink)' }}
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
