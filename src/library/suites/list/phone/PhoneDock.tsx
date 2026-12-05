import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { House, LibraryBig, Search, Settings } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { useSafeAreaStore } from '../../../../services/androidSystemBars';
import { closeSettings, openSettings, useSettingsModalStore } from '../../../../stores/useSettingsModalStore';
import { useSearchNavigationStore } from '../../../../stores/useSearchNavigationStore';
import { selectDisplaySong, usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { PHONE_DOCK, usePhoneDockStore } from '../../../../stores/usePhoneDockStore';
import { leaveToHome, useListShellStore, type PhoneTab } from '../listShellStore';
import './phone.css';

// src/library/suites/list/phone/PhoneDock.tsx
// 手机底部导航胶囊（100% GPU 合成动画版）：
// - 外框尺寸恒定，收起/展开仅用 clip-path + 每个页签按钮的 transform: translate3d 完成，零 Layout Reflow；
// - 选中底光改为单节点 translate3d 滑动，替代 Framer Motion 的 layoutId FLIP 布局测量；
// - 滚动折叠监听收窄：忽略设置页、弹窗抽屉、视觉播放页与主页程序化吸附滚动（data-phone-gliding）。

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
    const again = shell.phoneTab === tab && !settingsOpen && !shell.openCollection;
    if (tab === 'library' && again) shell.setLibraryAt('index');
    if (tab === 'home' && again) shell.setHomeMix(null);
    if (tab !== 'search' || again) search.hideSearchOverlay();
    home?.onNativeTabSelected?.();
    shell.setPhoneTab(tab);
    usePhoneDockStore.getState().setCollapsed(false);
    leaveToHome();
};

const COLLAPSE_AFTER = 28;
const EXPAND_AFTER = 28;
const NEAR_TOP = 44;
const TOGGLE_COOLDOWN_MS = 280;

const IGNORED_SCROLL_ANCESTOR = '[data-folia-settings-overlay], [data-folia-themed-overlay], [data-folia-command-overlay], [data-folia-studio-overlay], [data-phone-player], [data-phone-gliding="true"]';

/** 仅响应资料库主体页面的纵向滚动，带防抖冷却，避免微小抖动引发底栏抽搐。 */
const useCollapseOnScroll = (enabled: boolean): void => {
    useEffect(() => {
        const setCollapsed = usePhoneDockStore.getState().setCollapsed;
        if (!enabled) {
            setCollapsed(false);
            return undefined;
        }
        const last = new WeakMap<EventTarget, number>();
        const travel = new WeakMap<EventTarget, number>();
        let lastToggleAt = 0;
        const applyCollapsed = (next: boolean) => {
            const store = usePhoneDockStore.getState();
            if (store.collapsed === next) return;
            const now = performance.now();
            if (now - lastToggleAt < TOGGLE_COOLDOWN_MS) return;
            lastToggleAt = now;
            setCollapsed(next);
        };
        const onScroll = (event: Event) => {
            const target = event.target === document ? document.scrollingElement : event.target;
            if (!(target instanceof Element)) return;
            if (target.closest(IGNORED_SCROLL_ANCESTOR)) return;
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
            const before = travel.get(target) ?? 0;
            const sum = Math.sign(before) === Math.sign(delta) ? before + delta : delta;
            travel.set(target, sum);
            if (sum > COLLAPSE_AFTER) applyCollapsed(true);
            else if (sum < -EXPAND_AFTER) applyCollapsed(false);
        };
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        return () => {
            document.removeEventListener('scroll', onScroll, { capture: true });
            setCollapsed(false);
        };
    }, [enabled]);
};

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

    useCollapseOnScroll(hasSong && !settingsOpen);
    const collapsed = usePhoneDockStore(state => state.collapsed) && hasSong && !settingsOpen;
    const active: TabName = settingsOpen ? 'settings' : isSearchOpen ? 'search' : phoneTab;
    const activeIndex = Math.max(0, TABS.findIndex(tab => tab.name === active));
    const host = typeof document === 'undefined' ? null : document.querySelector('[data-folia-app-shell]') ?? document.body;
    if (!host) return null;

    const expandedWidth = Math.max(240, viewport - PHONE_DOCK.margin * 2);
    const pad = 4;
    const pillWidth = collapsed ? PHONE_DOCK.collapsedTabWidth : expandedWidth;
    const pillHeight = collapsed ? PHONE_DOCK.tabHeight - 8 : PHONE_DOCK.tabHeight;
    const slotWidth = (pillWidth - pad * 2) / TABS.length;
    const glowX = pad + activeIndex * slotWidth;

    return createPortal(
        <nav
            aria-label={t('libraryList.sidebar')}
            data-list-phone-tabbar
            data-collapsed={collapsed || undefined}
            className="phone-glass fixed"
            style={{
                ...style,
                backgroundColor: undefined,
                left: PHONE_DOCK.margin,
                bottom: safeBottom + PHONE_DOCK.bottomGap + (collapsed ? 4 : 0),
                width: pillWidth,
                height: pillHeight,
                padding: pad,
                zIndex: settingsOpen ? 102 : 91,
                contain: 'layout style',
                transition: 'width 360ms cubic-bezier(0.32, 0.72, 0, 1), height 360ms cubic-bezier(0.32, 0.72, 0, 1), bottom 360ms cubic-bezier(0.32, 0.72, 0, 1)',
            }}
        >
            {/* 选中指示底光：纯 GPU transform */}
            <span
                aria-hidden
                className="phone-tab-glow pointer-events-none absolute left-0 rounded-full"
                style={{
                    top: pad,
                    bottom: pad,
                    width: slotWidth,
                    transform: `translate3d(${glowX}px, 0, 0)`,
                    transition: 'transform 360ms cubic-bezier(0.32, 0.72, 0, 1), width 360ms cubic-bezier(0.32, 0.72, 0, 1)',
                    willChange: 'transform',
                }}
            />

            <div className="relative flex h-full w-full items-stretch overflow-hidden rounded-full">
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
                            className="ph-press relative flex min-w-0 flex-1 flex-col items-center justify-center rounded-full text-[10.5px]"
                            style={{
                                color: isActive ? 'var(--text-accent)' : undefined,
                                transition: 'color 160ms ease',
                            }}
                        >
                            <span
                                className="relative block"
                                style={{
                                    opacity: isActive ? 1 : 0.62,
                                    transform: `translate3d(0, ${collapsed ? 6 : 0}px, 0) scale(${isActive ? 1.05 : 1})`,
                                    transition: 'transform 360ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease',
                                }}
                            >
                                <Icon size={21} strokeWidth={isActive ? 2.3 : 1.9} />
                            </span>
                            <span
                                className={`relative block max-w-full truncate leading-[14px] ${isActive ? 'font-semibold' : 'opacity-60'}`}
                                style={{
                                    opacity: collapsed ? 0 : isActive ? 1 : 0.62,
                                    transform: `scale(${collapsed ? 0.85 : 1})`,
                                    transition: 'opacity 220ms ease, transform 320ms cubic-bezier(0.32, 0.72, 0, 1)',
                                }}
                            >
                                {t(label)}
                            </span>
                        </button>
                    );
                })}
            </div>
        </nav>,
        host,
    );
};

export default PhoneDock;
