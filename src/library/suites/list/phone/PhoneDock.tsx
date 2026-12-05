import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { House, LibraryBig, Search, Settings } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { useSafeAreaStore } from '../../../../services/androidSystemBars';
import { closeSettings, openSettings, useSettingsModalStore } from '../../../../stores/useSettingsModalStore';
import { useSearchNavigationStore } from '../../../../stores/useSearchNavigationStore';
import { selectDisplaySong, usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { PHONE_DOCK, PHONE_DOCK_SPRING, usePhoneDockStore } from '../../../../stores/usePhoneDockStore';
import { leaveToHome, useListShellStore, type PhoneTab } from '../listShellStore';
import { PHONE_SPRING } from './phoneMotion';
import './phone.css';

// src/library/suites/list/phone/PhoneDock.tsx
// 手机排法底部浮着的页签胶囊：主页、搜索、资料库、设置。离屏幕底边（手势条之上）和两侧都留一截，内容从它后面滚过去；
// 选中的那一格底下有一颗发光的小胶囊，换页签时滑过去。设置打开的是整页的设置，所以设置开着时胶囊要浮在它上面：
// 挂到应用外壳上（主题变量也在那里），层级跟着抬。
// 往下翻页面时收起（学 Apple Music）：只剩四个图标、矮一点、缩到左下角，迷你播放条（DockedPlayerBar）缩到右下角和它并排；
// 往回翻、翻回顶上、换页签时展开。没有在放的歌时不收（右边没东西可放）。

type TabName = PhoneTab | 'settings';

const TABS: readonly { name: TabName; icon: React.FC<{ size?: number; strokeWidth?: number }>; label: string }[] = [
    { name: 'home', icon: House, label: 'libraryList.phoneHome' },
    { name: 'search', icon: Search, label: 'libraryList.search' },
    { name: 'library', icon: LibraryBig, label: 'libraryList.phoneLibrary' },
    { name: 'settings', icon: Settings, label: 'libraryList.settings' },
];

/** 换到一个页签：收起设置和搜索结果，从集合里退回首页。 */
export const goPhoneTab = (tab: PhoneTab, home: LibraryHomeSurfaceProps | null): void => {
    const shell = useListShellStore.getState();
    const search = useSearchNavigationStore.getState();
    const settingsOpen = useSettingsModalStore.getState().settingsModalState.isOpen;
    if (settingsOpen) closeSettings();
    // 再点一次当前的页签：回到这一页签的最上层（资料库回目录，主页收起打开的推荐，搜索收起结果）。
    const again = shell.phoneTab === tab && !settingsOpen && !shell.openCollection;
    if (tab === 'library' && again) shell.setLibraryAt('index');
    if (tab === 'home' && again) shell.setHomeMix(null);
    if (tab !== 'search' || again) search.hideSearchOverlay();
    home?.onNativeTabSelected?.();
    shell.setPhoneTab(tab);
    usePhoneDockStore.getState().setCollapsed(false);
    leaveToHome();
};

/** 往下翻多少算「在往下看」，往回翻多少算「要找导航」（px）。 */
const COLLAPSE_AFTER = 6;
const EXPAND_AFTER = 10;
/** 离顶部这么近时总是展开。 */
const NEAR_TOP = 24;

/**
 * 听整页里所有竖着的滚动（捕获阶段，scroll 不冒泡）：往下翻收起，往回翻或回到顶上展开。
 * 每个滚动容器记着自己上一次的位置；横着滚的一排（scrollTop 不变）不算。
 */
const useCollapseOnScroll = (enabled: boolean): void => {
    useEffect(() => {
        const setCollapsed = usePhoneDockStore.getState().setCollapsed;
        if (!enabled) {
            setCollapsed(false);
            return undefined;
        }
        const last = new WeakMap<EventTarget, number>();
        const travel = new WeakMap<EventTarget, number>();
        const onScroll = (event: Event) => {
            const target = event.target === document ? document.scrollingElement : event.target;
            if (!(target instanceof Element)) return;
            const top = target.scrollTop;
            const previous = last.get(target);
            last.set(target, top);
            if (previous === undefined || previous === top) return;
            if (top < NEAR_TOP) {
                travel.set(target, 0);
                setCollapsed(false);
                return;
            }
            const delta = top - previous;
            // 同一个方向上累计，换方向从零算：手指抖一下不会来回翻。
            const before = travel.get(target) ?? 0;
            const sum = Math.sign(before) === Math.sign(delta) ? before + delta : delta;
            travel.set(target, sum);
            if (sum > COLLAPSE_AFTER) setCollapsed(true);
            else if (sum < -EXPAND_AFTER) setCollapsed(false);
        };
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => {
            document.removeEventListener('scroll', onScroll, { capture: true });
            setCollapsed(false);
        };
    }, [enabled]);
};

/** 窗口宽度（转屏时跟着变）：展开的胶囊宽度要用数值，才能和收起的宽度之间做弹簧。 */
export const useWindowWidth = (): number => {
    const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 390 : window.innerWidth));
    useEffect(() => {
        const onResize = () => setWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return width;
};

const PhoneDock: React.FC<{ home: LibraryHomeSurfaceProps | null; style: React.CSSProperties }> = ({ home, style }) => {
    const { t } = useTranslation();
    const phoneTab = useListShellStore(state => state.phoneTab);
    const settingsOpen = useSettingsModalStore(state => state.settingsModalState.isOpen);
    const isSearchOpen = useSearchNavigationStore(state => state.isSearchOpen);
    const hasSong = usePlaybackStore(state => Boolean(selectDisplaySong(state)));
    const safeBottom = useSafeAreaStore(state => state.bottom);
    const viewport = useWindowWidth();
    useCollapseOnScroll(hasSong);
    const collapsed = usePhoneDockStore(state => state.collapsed) && hasSong;
    const active: TabName = settingsOpen ? 'settings' : isSearchOpen ? 'search' : phoneTab;
    const host = typeof document === 'undefined' ? null : document.querySelector('[data-folia-app-shell]') ?? document.body;
    if (!host) return null;

    const expandedWidth = viewport - PHONE_DOCK.margin * 2;

    return createPortal(
        <motion.nav
            aria-label={t('libraryList.sidebar')}
            data-list-phone-tabbar
            data-collapsed={collapsed || undefined}
            className="phone-glass fixed flex items-stretch p-1"
            initial={false}
            animate={{
                width: collapsed ? PHONE_DOCK.collapsedTabWidth : expandedWidth,
                height: collapsed ? PHONE_DOCK.collapsedHeight : PHONE_DOCK.tabHeight,
            }}
            transition={PHONE_DOCK_SPRING}
            style={{
                ...style,
                backgroundColor: undefined,
                left: PHONE_DOCK.margin,
                bottom: safeBottom + PHONE_DOCK.bottomGap,
                // 设置整页（z-100）开着时浮在它上面；平时和迷你播放条同层，弹窗照旧盖得住它。
                zIndex: settingsOpen ? 102 : 91,
            }}
        >
            {TABS.map(({ name, icon: Icon, label }) => {
                const isActive = name === active;
                return (
                    <button
                        key={name}
                        type="button"
                        aria-label={t(label)}
                        aria-current={isActive ? 'page' : undefined}
                        data-list-phone-tab={name}
                        onClick={() => {
                            if (name === 'settings') {
                                usePhoneDockStore.getState().setCollapsed(false);
                                if (!settingsOpen) openSettings('options');
                                return;
                            }
                            goPhoneTab(name, home);
                        }}
                        className="phone-pressable relative flex min-w-0 flex-1 flex-col items-center justify-center rounded-full text-[10.5px]"
                        style={{ color: isActive ? 'var(--text-accent)' : undefined }}
                    >
                        {isActive && (
                            <motion.span
                                layoutId="phone-tab-glow"
                                aria-hidden
                                className="phone-tab-glow absolute inset-0 rounded-full"
                                transition={PHONE_SPRING}
                            />
                        )}
                        <span className={`relative transition-transform duration-300 ${isActive ? 'scale-105' : 'opacity-60'}`}>
                            <Icon size={collapsed ? 21 : 22} strokeWidth={isActive ? 2.3 : 1.9} />
                        </span>
                        <AnimatePresence initial={false}>
                            {!collapsed && (
                                <motion.span
                                    key="label"
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.18 }}
                                    className={`relative block max-w-full truncate leading-[14px] ${isActive ? 'font-semibold' : 'opacity-60'}`}
                                >
                                    {t(label)}
                                </motion.span>
                            )}
                        </AnimatePresence>
                    </button>
                );
            })}
        </motion.nav>,
        host,
    );
};

export default PhoneDock;
