import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { House, LibraryBig, Search, Settings } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { useSafeAreaStore } from '../../../../services/androidSystemBars';
import { closeSettings, openSettings, useSettingsModalStore } from '../../../../stores/useSettingsModalStore';
import { useSearchNavigationStore } from '../../../../stores/useSearchNavigationStore';
import { selectDisplaySong, usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { canCollapsePhoneDock, PHONE_DOCK, phoneDockFrame, phoneDockTransition, usePhoneDockStore } from '../../../../stores/usePhoneDockStore';
import { useViewportWidth } from '../../../../hooks/usePhoneViewport';
import { leaveToHome, useListShellStore, type PhoneTab } from '../listShellStore';
import './phone.css';

// src/library/suites/list/phone/PhoneDock.tsx
// 手机底部导航胶囊（100% GPU 合成动画版）：
// - 外框尺寸恒定，收起/展开仅用 clip-path + 每个页签按钮的 transform: translate3d 完成，零 Layout Reflow；
// - 选中底光改为单节点 translate3d 滑动，替代 Framer Motion 的 layoutId FLIP 布局测量；
// - 滚动折叠监听收窄：忽略设置页、弹窗抽屉、视觉播放页与主页程序化吸附滚动（data-phone-gliding）。

type TabName = PhoneTab;

const TABS: readonly { name: TabName; icon: React.FC<{ size?: number; strokeWidth?: number }>; label: string }[] = [
    { name: 'home', icon: House, label: 'libraryList.phoneHome' },
    { name: 'search', icon: Search, label: 'libraryList.search' },
    { name: 'library', icon: LibraryBig, label: 'libraryList.phoneLibrary' },
    { name: 'settings', icon: Settings, label: 'libraryList.settings' },
];

/** 换到任意一个底栏同级页签（主页 / 搜索 / 资料库 / 设置）：同一层级、同一优先级。
 *  切去其他页签时保留资料库内已打开的文件夹 / 歌单层（三套界面一致），仅在再次点按当前页签时退回该页签顶层。 */
export const goPhoneTab = (tab: PhoneTab, home: LibraryHomeSurfaceProps | null): void => {
    const shell = useListShellStore.getState();
    const search = useSearchNavigationStore.getState();
    const dock = usePhoneDockStore.getState();
    const settingsOpen = useSettingsModalStore.getState().settingsModalState.isOpen;
    const sameTab = shell.phoneTab === tab;
    const ownedCollectionOpen = dock.collectionOwnerTab === tab && (Boolean(shell.openCollection) || Boolean(dock.suiteCollectionPop));
    if (sameTab && ownedCollectionOpen) {
        if (dock.suiteCollectionPop) dock.suiteCollectionPop();
        else leaveToHome();
        return;
    }
    const again = sameTab && !ownedCollectionOpen;
    if (tab === 'settings') {
        search.hideSearchOverlay();
        home?.onNativeTabSelected?.();
        shell.setPhoneTab('settings');
        dock.setCollapsed(false);
        if (!settingsOpen || again) openSettings('options');
        return;
    }
    if (settingsOpen) closeSettings();
    if (tab === 'library' && again) shell.setLibraryAt('index');
    if (tab === 'home' && again) shell.setHomeMix(null);
    if (tab !== 'search' || again) search.hideSearchOverlay();
    home?.onNativeTabSelected?.();
    shell.setPhoneTab(tab);
    dock.setCollapsed(false);
};

const COLLAPSE_AFTER = 28;
const EXPAND_AFTER = 28;
const NEAR_TOP = 44;
const TOGGLE_COOLDOWN_MS = 280;

const IGNORED_SCROLL_ANCESTOR = '[data-folia-themed-overlay], [data-folia-command-overlay], [data-folia-studio-overlay], [data-phone-player], [data-phone-gliding="true"]';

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

export const useWindowWidth = useViewportWidth;

/** 手指横移这么多（px）、而且主要是横着，才算在页签上划（不然是点按）。 */
const TAB_SWIPE_LOCK_PX = 6;
/** 划动时底光鼓起来的大小（照 iOS 26 液态玻璃页签：手指按住拖动时选中的那块变大一点、跟着手指走）。 */
const LENS_LIFT_X = 1.08;
const LENS_LIFT_Y = 1.12;

const tick = (): void => {
    try {
        navigator.vibrate?.(6);
    } catch {
        // 没有震动的设备不管。
    }
};

const PhoneDock: React.FC<{ home: LibraryHomeSurfaceProps | null; style: React.CSSProperties }> = ({ home, style }) => {
    const { t } = useTranslation();
    const phoneTab = useListShellStore(state => state.phoneTab);
    const settingsOpen = useSettingsModalStore(state => state.settingsModalState.isOpen);
    const isSearchOpen = useSearchNavigationStore(state => state.isSearchOpen);
    const hasSong = usePlaybackStore(state => Boolean(selectDisplaySong(state)));
    const safeBottom = useSafeAreaStore(state => state.bottom);
    const viewport = useWindowWidth();
    // 在页签胶囊上横着划（照 iOS 26 液态玻璃页签）：底光鼓起来跟着手指走，经过哪个页签哪个亮，松手落到那一格、换过去。
    // 跟手那段直接写底光的 CSS 变量（--ph-lens），不经 React；只有「按住了 / 经过了哪一格」两个离散状态走 state。
    const glowRef = useRef<HTMLSpanElement>(null);
    const swipeRef = useRef<{ id: number; startX: number; startY: number; locked: boolean; index: number } | null>(null);
    const suppressClickUntilRef = useRef(0);
    const [lensIndex, setLensIndex] = useState<number | null>(null);

    useCollapseOnScroll(hasSong);
    // 窄屏（翻盖 / 窄的外屏）放不下收起的那一行时一直是两行。
    const collapsed = usePhoneDockStore(state => state.collapsed) && hasSong && canCollapsePhoneDock(viewport);
    const active: TabName = settingsOpen ? 'settings' : isSearchOpen ? 'search' : phoneTab;
    const activeIndex = Math.max(0, TABS.findIndex(tab => tab.name === active));
    const host = typeof document === 'undefined' ? null : document.querySelector('[data-folia-app-shell]') ?? document.body;
    if (!host) return null;

    // 大屏（折叠屏内屏）上限宽居中，小屏左右各留 margin（phoneDockFrame）。
    // 收成一行 / 展开全走合成器（clip-path 与 transform 的 CSS 过渡）：页签胶囊的盒子永远是展开时的大小，收起时用 clip-path
    // 只露出左边 168px、上下各裁 4px，四个按钮各自平移到收起后的位置，底光平移加缩放。原来改 width / height / bottom，
    // 每帧重排、重画毛玻璃，主线程又只有 60Hz，比旁边 120Hz 的滚动明显卡。
    const frame = phoneDockFrame(viewport);
    const width = frame.width;
    const height = PHONE_DOCK.tabHeight;
    const pad = 4;
    const collapsedWidth = PHONE_DOCK.collapsedTabWidth;
    const slot = (width - pad * 2) / TABS.length;
    const collapsedSlot = (collapsedWidth - pad * 2) / TABS.length;
    const bottom = safeBottom + PHONE_DOCK.bottomGap;
    const glowTransform = collapsed
        ? `translate3d(${pad + activeIndex * collapsedSlot}px, 0, 0) scale(${collapsedSlot / slot}, ${(height - 16) / (height - 8)})`
        : `translate3d(${pad + activeIndex * slot}px, 0, 0) scale(1, 1)`;

    // 手指在胶囊里的横坐标 → 底光此刻的样子与它下面是哪一格（收成一行时按收起后那四格算）。
    const slotWidth = collapsed ? collapsedSlot : slot;
    const railWidth = collapsed ? collapsedWidth : width;
    const lensAt = (localX: number): { transform: string; index: number } => {
        const index = Math.max(0, Math.min(TABS.length - 1, Math.floor((localX - pad) / slotWidth)));
        const shown = slotWidth * LENS_LIFT_X;
        const left = Math.max(pad - (shown - slotWidth) / 2, Math.min(railWidth - pad - shown + (shown - slotWidth) / 2, localX - shown / 2));
        const baseScaleX = slotWidth / slot;
        const baseScaleY = collapsed ? (height - 16) / (height - 8) : 1;
        return { transform: `translate3d(${left}px, 0, 0) scale(${baseScaleX * LENS_LIFT_X}, ${baseScaleY * LENS_LIFT_Y})`, index };
    };
    const onSwipeDown = (event: React.PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        swipeRef.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, locked: false, index: activeIndex };
    };
    const onSwipeMove = (event: React.PointerEvent<HTMLElement>) => {
        const swipe = swipeRef.current;
        if (!swipe || swipe.id !== event.pointerId) return;
        const dx = event.clientX - swipe.startX;
        const dy = event.clientY - swipe.startY;
        if (!swipe.locked) {
            if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
                swipeRef.current = null;
                return;
            }
            if (!(Math.abs(dx) > TAB_SWIPE_LOCK_PX && Math.abs(dx) > Math.abs(dy))) return;
            swipe.locked = true;
            event.currentTarget.setPointerCapture?.(event.pointerId);
        }
        const lens = lensAt(event.clientX - event.currentTarget.getBoundingClientRect().left);
        glowRef.current?.style.setProperty('--ph-lens', lens.transform);
        if (lens.index !== swipe.index || lensIndex === null) {
            if (lens.index !== swipe.index) tick();
            swipe.index = lens.index;
            setLensIndex(lens.index);
        }
    };
    const onSwipeEnd = (event: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
        const swipe = swipeRef.current;
        if (!swipe || swipe.id !== event.pointerId) return;
        swipeRef.current = null;
        if (!swipe.locked) return;
        suppressClickUntilRef.current = performance.now() + 300;
        setLensIndex(null);
        if (!cancelled && swipe.index !== activeIndex) goPhoneTab(TABS[swipe.index].name, home);
    };
    const swipeHandlers = {
        onPointerDown: onSwipeDown,
        onPointerMove: onSwipeMove,
        onPointerUp: (event: React.PointerEvent<HTMLElement>) => onSwipeEnd(event, false),
        onPointerCancel: (event: React.PointerEvent<HTMLElement>) => onSwipeEnd(event, true),
        // 划过之后松手不算点按（指针被胶囊抓着，按钮本来也收不到，这里再挡一次）。
        onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
            if (performance.now() >= suppressClickUntilRef.current) return;
            event.preventDefault();
            event.stopPropagation();
        },
    };
    const lensShown = lensIndex !== null;
    const highlighted = lensShown ? lensIndex : activeIndex;

    return createPortal(
        <>
            {/* 阴影单独一层（clip-path 会裁掉胶囊自己的投影）：按可见大小缩放，阴影是虚的，看不出变形。 */}
            <div
                aria-hidden
                className="pointer-events-none fixed"
                style={{
                    left: frame.left,
                    bottom,
                    width,
                    height,
                    borderRadius: height / 2,
                    boxShadow: 'var(--ph-chrome-shadow)',
                    zIndex: 91,
                    transformOrigin: '0 50%',
                    scale: collapsed ? `${collapsedWidth / width} ${(height - 8) / height}` : '1 1',
                    transition: phoneDockTransition('scale'),
                }}
            />
            <nav
                aria-label={t('libraryList.sidebar')}
                data-list-phone-tabbar
                data-collapsed={collapsed || undefined}
                data-lens={lensShown || undefined}
                className="phone-glass fixed"
                {...swipeHandlers}
                style={{
                    ...style,
                    backgroundColor: undefined,
                    left: frame.left,
                    bottom,
                    width,
                    height,
                    padding: pad,
                    zIndex: 91,
                    contain: 'layout style',
                    boxShadow: 'none',
                    // 横着划由这里自己跟手（不交给 WebView 当成滚动或返回手势）。
                    touchAction: 'none',
                    clipPath: collapsed
                        ? `inset(4px ${width - collapsedWidth}px 4px 0px round ${(height - 8) / 2}px)`
                        : `inset(0px 0px 0px 0px round ${height / 2}px)`,
                    transition: phoneDockTransition('clip-path'),
                }}
            >
                {/* 选中指示底光：换页签与收起都只动 transform。 */}
                <span
                    ref={glowRef}
                    aria-hidden
                    className="phone-tab-glow pointer-events-none absolute left-0 rounded-full"
                    data-lens={lensShown || undefined}
                    style={{
                        top: pad,
                        bottom: pad,
                        width: slot,
                        transformOrigin: '0 50%',
                        // 划动时跟着手指（--ph-lens 由上面的手势逐帧写，不过渡）；松手后从手指那儿弹回落定的那一格。
                        transform: lensShown ? 'var(--ph-lens)' : glowTransform,
                        transition: lensShown ? 'background-color 160ms ease, box-shadow 160ms ease' : `${phoneDockTransition('transform')}, background-color 220ms ease, box-shadow 220ms ease`,
                        willChange: 'transform',
                    }}
                />

                <div className="relative flex h-full w-full items-stretch overflow-hidden rounded-full">
                    {TABS.map(({ name, icon: Icon, label }, index) => {
                        const isActive = name === active;
                        // 划动时亮的是手指底下那一格。
                        const isLit = index === highlighted;

                        return (
                            <button
                                key={name}
                                type="button"
                                aria-label={t(label)}
                                aria-current={isActive ? 'page' : undefined}
                                data-list-phone-tab={name}
                                onClick={() => goPhoneTab(name, home)}
                                className="ph-press relative flex min-w-0 flex-1 flex-col items-center justify-center rounded-full text-[10.5px]"
                                style={{
                                    color: isLit ? 'var(--text-accent)' : undefined,
                                    // 收起时挪到收起后那一格的正中；命中区域裁成那一格的宽度（不过渡，免得按钮互相盖住）。
                                    translate: collapsed ? `${(index + 0.5) * (collapsedSlot - slot)}px 0` : '0 0',
                                    clipPath: collapsed ? `inset(0px ${(slot - collapsedSlot) / 2}px)` : undefined,
                                    transition: `color 160ms ease, ${phoneDockTransition('translate')}`,
                                }}
                            >
                                <span
                                    className="relative block"
                                    style={{
                                        opacity: isLit ? 1 : 0.62,
                                        transform: `translate3d(0, ${collapsed ? 6 : 0}px, 0) scale(${isLit ? (lensShown ? 1.12 : 1.05) : 1})`,
                                        transition: `${phoneDockTransition('transform')}, opacity 220ms ease`,
                                    }}
                                >
                                    <Icon size={21} strokeWidth={isLit ? 2.3 : 1.9} />
                                </span>
                                <span
                                    className={`relative block max-w-full truncate leading-[14px] ${isLit ? 'font-semibold' : 'opacity-60'}`}
                                    style={{
                                        opacity: collapsed ? 0 : isLit ? 1 : 0.62,
                                        transform: `scale(${collapsed ? 0.85 : 1})`,
                                        transition: `opacity 220ms ease, ${phoneDockTransition('transform')}`,
                                    }}
                                >
                                    {t(label)}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </nav>
        </>,
        host,
    );
};

export default PhoneDock;
