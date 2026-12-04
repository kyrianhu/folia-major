import { useEffect, useState } from 'react';

// src/library/suites/list/listLayout.ts
// 列表界面的尺寸：侧栏宽度（窄窗口收成只有图标的一条）与底部播放条的高度。宽度与高度写进根元素的 CSS 变量，
// 搜索页、底部播放条等画在这套 suite 之外的东西按变量让位；没有这套 suite 时变量不在，它们用 0。
// 手机（窄于 640px）上没有侧栏：底部是一排页签（ListPhoneNav），它的高度也写进变量，内容区和播放条让在它上面。

export const LIST_RAIL_WIDTH = 236;
export const LIST_RAIL_COMPACT_WIDTH = 76;
/** 窗口窄于它时侧栏只留图标。 */
const COMPACT_BELOW = 820;

export const LIST_RAIL_LEFT_VAR = '--library-rail-left';

/** 窗口窄于它时是手机排法：侧栏换成底部页签，歌曲一行两层字。和 Tailwind 的 `sm:` 断点是同一个数。 */
export const LIST_PHONE_BELOW = 640;
/** 底部页签的高度（不含系统手势条让出的那一截）。 */
export const LIST_TABBAR_HEIGHT = 56;
export const LIST_TABBAR_HEIGHT_VAR = '--list-tabbar-height';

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

export const useListPhone = (): boolean => useViewportBelow(LIST_PHONE_BELOW);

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

/** 手机排法挂着时写底部页签的高度（含系统手势条），卸载时撤掉。 */
export const useListTabbarVariable = (enabled: boolean): void => {
    useEffect(() => {
        if (!enabled) return undefined;
        const root = document.documentElement;
        root.style.setProperty(LIST_TABBAR_HEIGHT_VAR, `calc(${LIST_TABBAR_HEIGHT}px + env(safe-area-inset-bottom, 0px))`);
        return () => {
            root.style.removeProperty(LIST_TABBAR_HEIGHT_VAR);
        };
    }, [enabled]);
};

/** 内容区底边让出的高度：停靠播放条加手机的底部页签（各自不在时是 0）。 */
export const LIST_BOTTOM_INSET = 'calc(var(--docked-player-height, 0px) + var(--list-tabbar-height, 0px))';

/** 集合、歌手、首页内容区共用的外框：让开侧栏、底部播放条与手机的底部页签。 */
export const LIST_CONTENT_STYLE: React.CSSProperties = {
    left: 'var(--library-rail-left, 0px)',
    bottom: LIST_BOTTOM_INSET,
    backgroundColor: 'var(--bg-color)',
    color: 'var(--text-primary)',
};
