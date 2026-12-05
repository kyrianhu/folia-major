import { create } from 'zustand';
import { getStoredString, setStoredString } from './storagePrimitives';

// src/stores/usePhoneDockStore.ts
// 手机排法底部那两颗胶囊（页签胶囊在列表界面的 phone/PhoneDock，迷你播放条在 docked-player/DockedPlayerBar）
// 的折叠状态、当前页签与用户自定义不透明度（实时写入 --ph-chrome-alpha，默认 30% 保留液态玻璃质感）。

export type PhoneDockTab = 'home' | 'search' | 'library' | 'settings';

export const PHONE_CAPSULE_OPACITY_KEY = 'phone_capsule_opacity';
export const DEFAULT_PHONE_CAPSULE_OPACITY = 0.3;

const clampOpacity = (value: number): number => (
    Number.isFinite(value) ? Math.min(1, Math.max(0, Math.round(value * 100) / 100)) : DEFAULT_PHONE_CAPSULE_OPACITY
);

const applyCapsuleOpacityVar = (value: number): void => {
    if (typeof document === 'undefined') return;
    const alpha = clampOpacity(value);
    const blurPx = alpha <= 0 ? 0 : Math.round(Math.min(20, alpha * 44) * 10) / 10;
    const saturate = (1 + Math.min(0.75, alpha * 1.8)).toFixed(2);
    const shadowScale = alpha <= 0 ? 0 : Math.min(1, 0.18 + alpha * 1.35);
    const style = document.documentElement.style;
    style.setProperty('--ph-chrome-alpha', String(alpha));
    style.setProperty('--ph-chrome-blur', `${blurPx}px`);
    style.setProperty('--ph-chrome-saturate', saturate);
    style.setProperty('--ph-chrome-shadow-scale', shadowScale.toFixed(2));
};

const readInitialCapsuleOpacity = (): number => {
    const raw = getStoredString(PHONE_CAPSULE_OPACITY_KEY, '');
    if (!raw) return DEFAULT_PHONE_CAPSULE_OPACITY;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampOpacity(parsed) : DEFAULT_PHONE_CAPSULE_OPACITY;
};

const initialCapsuleOpacity = readInitialCapsuleOpacity();
applyCapsuleOpacityVar(initialCapsuleOpacity);

type PhoneDockState = {
    collapsed: boolean;
    setCollapsed: (collapsed: boolean) => void;
    /** 手机底部四标签当前所在的页面（主页 / 搜索 / 资料库）；供三套资料库界面共用。 */
    activeTab: PhoneDockTab;
    setActiveTab: (tab: PhoneDockTab) => void;
    /** 底部胶囊背景不透明度（0–1，默认 0.30）。 */
    capsuleOpacity: number;
    setCapsuleOpacity: (opacity: number) => void;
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
    capsuleOpacity: initialCapsuleOpacity,
    setCapsuleOpacity: (opacity) => {
        const next = clampOpacity(opacity);
        if (get().capsuleOpacity === next) return;
        setStoredString(PHONE_CAPSULE_OPACITY_KEY, String(next));
        applyCapsuleOpacityVar(next);
        set({ capsuleOpacity: next });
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
