import { useEffect, useState } from 'react';

// src/library/suites/list/listLayout.ts
// 列表界面的尺寸：侧栏宽度（窄窗口收成只有图标的一条）与底部播放条的高度。宽度与高度写进根元素的 CSS 变量，
// 搜索页、底部播放条等画在这套 suite 之外的东西按变量让位；没有这套 suite 时变量不在，它们用 0。

export const LIST_RAIL_WIDTH = 236;
export const LIST_RAIL_COMPACT_WIDTH = 64;
/** 窗口窄于它时侧栏只留图标。 */
const COMPACT_BELOW = 820;

export const LIST_RAIL_LEFT_VAR = '--library-rail-left';

const isCompactViewport = () => typeof window !== 'undefined' && window.innerWidth < COMPACT_BELOW;

export const useListRailCompact = (): boolean => {
    const [compact, setCompact] = useState(isCompactViewport);
    useEffect(() => {
        const onResize = () => setCompact(isCompactViewport());
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return compact;
};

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

/** 集合、歌手、首页内容区共用的外框：让开侧栏与底部播放条。 */
export const LIST_CONTENT_STYLE: React.CSSProperties = {
    left: 'var(--library-rail-left, 0px)',
    bottom: 'var(--docked-player-height, 0px)',
    backgroundColor: 'var(--bg-color)',
    color: 'var(--text-primary)',
};
