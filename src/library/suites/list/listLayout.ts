import { useEffect, useState } from 'react';
import { useIsPhoneViewport } from '../../../hooks/usePhoneViewport';
import { PHONE_DOCK } from '../../../stores/usePhoneDockStore';

// src/library/suites/list/listLayout.ts
// 列表界面的尺寸：侧栏宽度（窄窗口收成只有图标的一条）与底部播放条的高度。宽度与高度写进根元素的 CSS 变量，
// 搜索页、底部播放条等画在这套 suite 之外的东西按变量让位；没有这套 suite 时变量不在，它们用 0。
// 手机（窄于 640px）上没有侧栏：底部浮着页签胶囊和迷你播放条（phone/PhoneDock、DockedPlayerBar），内容一直铺到屏幕底边（手势条底下也是）、
// 从胶囊后面滚过去，滚动区底下垫出胶囊占的高度（--list-scroll-pad），最后一行才露得出来。

export const LIST_RAIL_WIDTH = 236;
export const LIST_RAIL_COMPACT_WIDTH = 76;
/** 窗口窄于它时侧栏只留图标。 */
const COMPACT_BELOW = 820;

export const LIST_RAIL_LEFT_VAR = '--library-rail-left';

/** 窗口窄于它时是手机排法：侧栏换成底部页签，歌曲一行两层字。和 Tailwind 的 `sm:` 断点是同一个数。 */
export const LIST_PHONE_BELOW = 640;
/** 迷你播放条底边要让出的高度（页签胶囊连上下空隙和手势条，尺寸见 stores/usePhoneDockStore 的 PHONE_DOCK）。 */
export const LIST_TABBAR_HEIGHT_VAR = '--list-tabbar-height';
export const LIST_PHONE_ATTRIBUTE = 'data-list-phone';

const viewportNarrowerThan = (width: number) => typeof window !== 'undefined' && window.innerWidth < width;

/** 窗口宽度是否窄于 width，随窗口变。 */
const useViewportBelow = (width: number): boolean => {
    const [below, setBelow] = useState(() => viewportNarrowerThan(width));
    useEffect(() => {
        const onResize = () => setBelow(viewportNarrowerThan(width));
        onResize();
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [width]);
    return below;
};

export const useListRailCompact = (): boolean => useViewportBelow(COMPACT_BELOW);

export const useListPhone = (): boolean => useIsPhoneViewport();

/** 舞台挂着时写侧栏宽度的变量，卸载时撤掉。 */
export const useListRailVariable = (width: number): void => {
    useEffect(() => {
        const root = document.documentElement;
        root.style.setProperty(LIST_RAIL_LEFT_VAR, `${width}px`);
        return () => {
            root.style.removeProperty(LIST_RAIL_LEFT_VAR);
        };
    }, [width]);
};

/**
 * 手机排法挂着时写几个变量、在根元素上标 data-list-phone（list.css 据它把设置窗口铺成整页），卸载时撤掉：
 * 页签胶囊占的高度、内容区不再让底（铺到底）、滚动区底下垫多少。
 */
export const useListTabbarVariable = (enabled: boolean): void => {
    useEffect(() => {
        if (!enabled) return undefined;
        const root = document.documentElement;
        root.style.setProperty(
            LIST_TABBAR_HEIGHT_VAR,
            `calc(${PHONE_DOCK.tabHeight + PHONE_DOCK.gap + PHONE_DOCK.bottomGap}px + var(--folia-safe-bottom, 0px))`,
        );
        root.style.setProperty('--list-content-bottom', '0px');
        root.style.setProperty('--list-scroll-pad', `calc(var(--docked-player-height, 0px) + var(${LIST_TABBAR_HEIGHT_VAR}) + 18px)`);
        const ownedPhoneAttr = !root.hasAttribute('data-phone-shell');
        if (ownedPhoneAttr) root.setAttribute(LIST_PHONE_ATTRIBUTE, 'true');
        return () => {
            root.style.removeProperty(LIST_TABBAR_HEIGHT_VAR);
            root.style.removeProperty('--list-content-bottom');
            root.style.removeProperty('--list-scroll-pad');
            if (ownedPhoneAttr && !root.hasAttribute('data-phone-shell')) {
                root.removeAttribute(LIST_PHONE_ATTRIBUTE);
            }
        };
    }, [enabled]);
};

/** 内容区底边让出的高度：桌面上是停靠播放条；手机上内容铺到底（胶囊浮在上面）。 */
export const LIST_BOTTOM_INSET = 'var(--list-content-bottom, calc(var(--docked-player-height, 0px) + var(--list-tabbar-height, 0px)))';

/** 集合、歌手、首页内容区共用的外框：让开侧栏、底部播放条与手机的底部页签。 */
export const LIST_CONTENT_STYLE: React.CSSProperties = {
    left: 'var(--library-rail-left, 0px)',
    bottom: LIST_BOTTOM_INSET,
    backgroundColor: 'var(--bg-color)',
    color: 'var(--text-primary)',
};
