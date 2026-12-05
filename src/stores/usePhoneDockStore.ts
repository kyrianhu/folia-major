import { create } from 'zustand';

// src/stores/usePhoneDockStore.ts
// 手机排法底部那两颗胶囊（页签胶囊在列表界面的 phone/PhoneDock，迷你播放条在 docked-player/DockedPlayerBar）
// 收没收起来：往下翻页面时收成一排（左边页签只剩图标，迷你播放条缩到右下角和它并排），往回翻或回到顶上时展开。
// 两颗胶囊各自按这一份状态算位置，同一个弹簧一起动。

export type PhoneDockTab = 'home' | 'search' | 'library';

type PhoneDockState = {
    collapsed: boolean;
    setCollapsed: (collapsed: boolean) => void;
    /** 手机底部四标签当前所在的页面（主页 / 搜索 / 资料库）；供三套资料库界面共用。 */
    activeTab: PhoneDockTab;
    setActiveTab: (tab: PhoneDockTab) => void;
};

export const usePhoneDockStore = create<PhoneDockState>((set, get) => ({
    collapsed: false,
    setCollapsed: (collapsed) => {
        if (get().collapsed !== collapsed) set({ collapsed });
    },
    activeTab: 'home',
    setActiveTab: (activeTab) => {
        if (get().activeTab !== activeTab) set({ activeTab });
    },
}));

/** 两颗胶囊的尺寸（px）。展开：迷你播放条在上、页签胶囊在下，各占满一行；收起：同一行，页签在左。 */
export const PHONE_DOCK = {
    margin: 12,
    /** 离屏幕底边（手势条之上）的距离。 */
    bottomGap: 8,
    gap: 8,
    tabHeight: 58,
    collapsedHeight: 50,
    /** 收起时页签胶囊的宽度：四个图标。 */
    collapsedTabWidth: 4 * 40 + 8,
    miniHeight: 52,
} as const;

/**
 * 两颗胶囊收起 / 展开的过渡。用定长的缓动而不是弹簧：这里动的是宽高和位置（每帧要重新排版、重算底下的模糊），
 * 弹簧的尾巴要拖半秒多，手机上那段就是一顿一顿的；280ms 收完。
 */
export const PHONE_DOCK_SPRING = { type: 'tween' as const, duration: 0.28, ease: [0.2, 0, 0, 1] as const };
