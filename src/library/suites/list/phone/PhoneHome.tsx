import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { ChevronDown, EyeOff, Loader2 } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import type { SongResult } from '../../../../types';
import { useReducedMotionFor } from '../../../../hooks/useReducedMotionFor';
import { getSongArtistLabel, getSongCoverUrl } from '../../../../services/onlineMusic/songMetadata';
import { useSafeAreaStore } from '../../../../services/androidSystemBars';
import { useHiddenHomeSongsStore } from '../../../../stores/useHiddenHomeSongsStore';
import { usePhoneDockStore } from '../../../../stores/usePhoneDockStore';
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
// 手机的「主页」页签：采用纯 GPU translate3d 双页物理弹簧切换（0 = 我的喜欢，1 = 为你推荐）。
// - 彻底避免 JS 改写 scrollTop 与 WebView 原生惯性滚动互抢导致的画面抽搐；
// - 拖动未达阻尼阈值（24% 高度或 0.48 px/ms 快速甩动）时弹簧平滑回弹原页；
// - 成功切换页面时触发轻震动提示；第二页内部完全保留系统原生丝滑惯性滚动；
// - 长按歌曲弹出的移除菜单 Portal 到 document.body（z-[260]），保证永远显示在底栏胶囊上方。

const SWITCH_TRAVEL_RATIO = 0.24;
const FLICK_VELOCITY_PX_PER_MS = 0.48;
const FLICK_MIN_RATIO = 0.05;
const HOME_PAGE_SPRING = { type: 'spring' as const, stiffness: 320, damping: 34, mass: 0.9 };
const HOME_SNAP_BACK_SPRING = { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.85 };

const vibrateSnapHint = (): void => {
    try {
        navigator.vibrate?.(12);
    } catch {
        // 忽略无震动权限或不支持的环境。
    }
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

    const stageRef = useRef<HTMLDivElement>(null);
    const forYouScrollRef = useRef<HTMLDivElement>(null);
    const [page, setPage] = useState<0 | 1>(0);
    const pageRef = useRef<0 | 1>(0);
    pageRef.current = page;
    const [stageHeight, setStageHeight] = useState(() => (typeof window === 'undefined' ? 760 : window.innerHeight));
    const stageHeightRef = useRef(stageHeight);
    stageHeightRef.current = stageHeight;
    const pageY = useMotionValue(0);
    // 第一页上滑切换至第二页时自带类 Apple Music 景深微缩与柔和淡出（纯 GPU，零 React 重渲染）。
    const page0Scale = useTransform(pageY, [0, -Math.max(1, stageHeight)], [1, 0.94]);
    const page0Opacity = useTransform(pageY, [0, -Math.max(1, stageHeight)], [1, 0.48]);
    const activeAnimRef = useRef<ReturnType<typeof animate> | null>(null);

    const stopPageAnim = useCallback(() => {
        activeAnimRef.current?.stop();
        activeAnimRef.current = null;
    }, []);

    const goToPage = useCallback((next: 0 | 1, withHaptic = false) => {
        stopPageAnim();
        const height = stageHeightRef.current;
        const targetY = next === 0 ? 0 : -height;
        const changed = pageRef.current !== next;
        pageRef.current = next;
        setPage(next);
        if (next === 0) {
            usePhoneDockStore.getState().setCollapsed(false);
        }
        if (withHaptic && changed) vibrateSnapHint();
        if (reduced) {
            pageY.set(targetY);
            return;
        }
        activeAnimRef.current = animate(pageY, targetY, HOME_PAGE_SPRING);
    }, [pageY, reduced, stopPageAnim]);

    // 跟随容器高度更新，横竖屏或安全区变化时即时对齐当前页偏移。
    useEffect(() => {
        const element = stageRef.current;
        if (!element) return undefined;
        const sync = () => {
            const nextHeight = element.clientHeight || window.innerHeight;
            stageHeightRef.current = nextHeight;
            setStageHeight(nextHeight);
            stopPageAnim();
            pageY.set(pageRef.current === 0 ? 0 : -nextHeight);
        };
        sync();
        if (typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(sync);
        observer.observe(element);
        return () => observer.disconnect();
    }, [pageY, stopPageAnim]);

    // 绑定双页手势：零 scrollTop 冲突，带真实阻尼阻力与未到位弹簧回弹。
    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return undefined;

        let startX = 0;
        let startY = 0;
        let lastY = 0;
        let lastTime = 0;
        let velocityY = 0;
        let mode: 'idle' | 'x' | 'y' | 'native' = 'idle';
        let startedAtTop = true;

        const onTouchStart = (event: TouchEvent) => {
            if (event.touches.length !== 1) return;
            const touch = event.touches[0];
            startX = touch.clientX;
            startY = touch.clientY;
            lastY = touch.clientY;
            lastTime = performance.now();
            velocityY = 0;
            mode = 'idle';
            startedAtTop = (forYouScrollRef.current?.scrollTop ?? 0) <= 1;
        };

        const onTouchMove = (event: TouchEvent) => {
            if (event.touches.length !== 1) return;
            const touch = event.touches[0];
            const dx = touch.clientX - startX;
            const dy = touch.clientY - startY;

            if (mode === 'idle') {
                if (Math.hypot(dx, dy) < 8) return;
                if (Math.abs(dx) >= Math.abs(dy)) {
                    mode = 'x';
                    return;
                }
                if (pageRef.current === 0) {
                    mode = 'y';
                    stopPageAnim();
                } else {
                    // 第二页：只有滚到顶部且继续下拉时才接管回拉到第一页，其余情况 100% 交由原生滚动。
                    const scrollerTop = forYouScrollRef.current?.scrollTop ?? 0;
                    if (startedAtTop && dy > 0 && scrollerTop <= 1) {
                        mode = 'y';
                        stopPageAnim();
                    } else {
                        mode = 'native';
                        return;
                    }
                }
            }

            if (mode !== 'y') return;
            // 不再 preventDefault（监听是 passive）：第一页本来就没有能竖着滚的东西（touch-action: pan-x 也挡掉了浏览器的竖向平移），
            // 第二页只有滚到顶再往下拉才接管，那时原生滚动本来就不动（overscroll-behavior: none）。

            const now = performance.now();
            const dt = Math.max(1, now - lastTime);
            velocityY = (touch.clientY - lastY) / dt;
            lastY = touch.clientY;
            lastTime = now;

            const height = stageHeightRef.current;
            if (pageRef.current === 0) {
                // 第一页：往下拉强橡皮筋锁住，往上拉跟手带柔和阻尼。
                const offset = dy > 0 ? dy * 0.2 : dy * 0.88;
                pageY.set(Math.max(-height * 1.05, offset));
            } else {
                // 第二页顶回拉：往下拉跟手带阻尼。
                const offset = Math.max(0, dy) * 0.88;
                pageY.set(Math.min(height * 0.08, -height + offset));
            }
        };

        const finishTouch = (cancelled: boolean) => {
            if (mode !== 'y') {
                mode = 'idle';
                return;
            }
            mode = 'idle';
            const height = Math.max(1, stageHeightRef.current);
            const current = pageY.get();
            if (pageRef.current === 0) {
                const pulledRatio = Math.max(0, -current) / height;
                const flickUp = -velocityY;
                if (!cancelled && (pulledRatio >= SWITCH_TRAVEL_RATIO || (flickUp >= FLICK_VELOCITY_PX_PER_MS && pulledRatio >= FLICK_MIN_RATIO))) {
                    goToPage(1, true);
                } else {
                    stopPageAnim();
                    activeAnimRef.current = animate(pageY, 0, HOME_SNAP_BACK_SPRING);
                }
            } else {
                const pulledRatio = Math.max(0, current + height) / height;
                const flickDown = velocityY;
                if (!cancelled && (pulledRatio >= SWITCH_TRAVEL_RATIO || (flickDown >= FLICK_VELOCITY_PX_PER_MS && pulledRatio >= FLICK_MIN_RATIO))) {
                    goToPage(0, true);
                } else {
                    stopPageAnim();
                    activeAnimRef.current = animate(pageY, -height, HOME_SNAP_BACK_SPRING);
                }
            }
        };

        const onTouchEnd = () => finishTouch(false);
        const onTouchCancel = () => finishTouch(true);

        // 从后台回来：上一次手势可能停在半路（切走时没收到 touchend），翻页动画也可能停在半路——一律复位到当前那一页。
        const onVisibility = () => {
            if (document.visibilityState !== 'visible') return;
            mode = 'idle';
            stopPageAnim();
            pageY.set(pageRef.current === 0 ? 0 : -stageHeightRef.current);
        };

        // 全部 passive：手指滑动不必等主线程（主线程忙时——比如回到前台读资料库——非 passive 的 touchmove 会让整页滑不动）。
        stage.addEventListener('touchstart', onTouchStart, { passive: true });
        stage.addEventListener('touchmove', onTouchMove, { passive: true });
        stage.addEventListener('touchend', onTouchEnd, { passive: true });
        stage.addEventListener('touchcancel', onTouchCancel, { passive: true });
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            stopPageAnim();
            stage.removeEventListener('touchstart', onTouchStart);
            stage.removeEventListener('touchmove', onTouchMove);
            stage.removeEventListener('touchend', onTouchEnd);
            stage.removeEventListener('touchcancel', onTouchCancel);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [goToPage, pageY, stopPageAnim]);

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
            <div ref={stageRef} className="relative h-full w-full overflow-hidden" aria-hidden={mix ? true : undefined} data-list-phone-snap>
                <motion.div
                    className="w-full"
                    style={{ y: pageY, willChange: 'transform' }}
                >
                    <motion.section
                        className="flex flex-col"
                        style={{
                            height: stageHeight,
                            paddingBottom: 'calc(var(--list-scroll-pad, 0px) - 4px)',
                            scale: reduced ? 1 : page0Scale,
                            opacity: reduced ? 1 : page0Opacity,
                            // 第一页只横着滚（「我的喜欢」那一排）；竖着的滑动全归翻页手势，浏览器不接管。
                            touchAction: 'pan-x',
                            transformOrigin: 'center bottom',
                            willChange: 'transform, opacity',
                        }}
                    >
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
                        <button
                            type="button"
                            onClick={() => goToPage(1, true)}
                            className="ph-press flex shrink-0 items-center justify-center gap-1 pt-2 text-[12px] opacity-55"
                        >
                            <ChevronDown size={14} />{t('libraryList.forYou')}
                        </button>
                    </motion.section>
                    <section
                        ref={forYouScrollRef}
                        className="phone-scroll overflow-y-auto overscroll-y-none"
                        style={{ height: stageHeight }}
                    >
                        <PhoneForYou home={listen} playback={playback} onOpenMix={setMix} onSongLongPress={setPendingRemoveSong} />
                    </section>
                </motion.div>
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
            {/* Portal 到 document.body（z-[260]），确保永远浮在底部四标签与迷你播放条之上 */}
            {typeof document !== 'undefined' && createPortal(
                <AnimatePresence>
                    {pendingRemoveSong && (
                        <motion.div
                            key="home-song-action-sheet"
                            data-folia-themed-overlay="true"
                            className="fixed inset-0 z-[260] flex items-end justify-center bg-black/45"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: reduced ? 0 : 0.2 }}
                            onClick={() => setPendingRemoveSong(null)}
                        >
                            <motion.div
                                role="dialog"
                                aria-modal="true"
                                aria-label={t('libraryList.removeFromHome')}
                                className="w-full overflow-hidden rounded-t-[28px] border-t border-[var(--ph-border)] px-5 pt-2.5 shadow-[0_-16px_48px_rgba(0,0,0,0.28)]"
                                style={{
                                    paddingBottom: Math.max(20, safeBottom + 18),
                                    backgroundColor: 'var(--ph-sheet)',
                                    color: 'var(--ph-sheet-ink)',
                                }}
                                initial={{ y: '100%' }}
                                animate={{ y: 0 }}
                                exit={{ y: '100%' }}
                                transition={reduced ? { duration: 0 } : HOME_PAGE_SPRING}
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
                                    {t('ui.cancel')}
                                </button>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>,
                document.body,
            )}
        </div>
    );
};

export default PhoneHome;
