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
    /** 换到 activeTab 之前在的那一页：设置页滑进来时据它定从哪边、隔几页滑进来。 */
    previousTab: PhoneDockTab;
    setActiveTab: (tab: PhoneDockTab) => void;
    /**
     * 设置整页此刻挂着没有。设置是延后渲染的（点下去之后再分片建整页，App 里最大的一棵树）：横带要等它建好再一起滑，
     * 不然前几页先走、设置半路才冒出来，建页那一下还会把正在滑的几帧卡住。
     */
    settingsPageMounted: boolean;
    setSettingsPageMounted: (mounted: boolean) => void;
    /** 底部胶囊背景不透明度（0–1，默认 0.30）。 */
    capsuleOpacity: number;
    setCapsuleOpacity: (opacity: number) => void;
    /**
     * 页签横带此刻停在哪一页（PHONE_TAB_ORDER 的序号）和换页时走过的那一段（落定后为 null）。由列表界面的手机外壳写，
     * 网格 / 布拉维晶格画在横带外面的东西（布拉维晶格的墙）照它跟着一起平移，任何一帧都与横带首尾相接。
     */
    stripIndex: number;
    stripPassing: { low: number; high: number } | null;
    setStrip: (index: number, passing: { low: number; high: number } | null) => void;
    /**
     * 网格 / 布拉维晶格在手机上打开着的集合层怎么整个退掉（没开着为 null）。集合层由宿主画在横带之上：底栏换页签、
     * 返回键先经它退掉，不然换了页签集合层还盖在上面。列表界面的集合走它自己的外壳（listShellStore），不用这里。
     */
    suiteCollectionPop: (() => void) | null;
    setSuiteCollectionPop: (pop: (() => void) | null) => void;
    /** 当前打开着的集合/文件夹归属哪个底部页签（默认 library），切去别的页签时保留该层不重置，切回时原样恢复。 */
    collectionOwnerTab: PhoneDockTab;
    setCollectionOwnerTab: (tab: PhoneDockTab) => void;
};

export const usePhoneDockStore = create<PhoneDockState>((set, get) => ({
    collapsed: false,
    setCollapsed: (collapsed) => {
        if (get().collapsed !== collapsed) set({ collapsed });
    },
    activeTab: 'home',
    previousTab: 'home',
    setActiveTab: (activeTab) => {
        const previousTab = get().activeTab;
        if (previousTab !== activeTab) set({ activeTab, previousTab });
    },
    settingsPageMounted: false,
    setSettingsPageMounted: (settingsPageMounted) => {
        if (get().settingsPageMounted !== settingsPageMounted) set({ settingsPageMounted });
    },
    capsuleOpacity: initialCapsuleOpacity,
    setCapsuleOpacity: (opacity) => {
        const next = clampOpacity(opacity);
        if (get().capsuleOpacity === next) return;
        setStoredString(PHONE_CAPSULE_OPACITY_KEY, String(next));
        applyCapsuleOpacityVar(next);
        set({ capsuleOpacity: next });
    },
    stripIndex: 0,
    stripPassing: null,
    setStrip: (stripIndex, stripPassing) => {
        const current = get();
        const samePassing = current.stripPassing === stripPassing || (
            current.stripPassing !== null && stripPassing !== null
            && current.stripPassing.low === stripPassing.low && current.stripPassing.high === stripPassing.high
        );
        if (current.stripIndex !== stripIndex || !samePassing) set({ stripIndex, stripPassing });
    },
    suiteCollectionPop: null,
    setSuiteCollectionPop: (suiteCollectionPop) => {
        if (get().suiteCollectionPop !== suiteCollectionPop) set({ suiteCollectionPop });
    },
    collectionOwnerTab: 'library',
    setCollectionOwnerTab: (collectionOwnerTab) => {
        if (get().collectionOwnerTab !== collectionOwnerTab) set({ collectionOwnerTab });
    },
}));

/** 横带上第 index 页此刻有没有在屏幕上（是当前页，或者正在换页、在走过的那一段里）。 */
export const isPhoneStripPageShown = (index: number, stripIndex: number, passing: { low: number; high: number } | null): boolean => (
    index === stripIndex || (passing !== null && index >= passing.low && index <= passing.high)
);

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

/** 大屏（折叠屏展开的内屏、平板）上两颗胶囊不铺满：最多这么宽、水平居中。 */
export const PHONE_DOCK_MAX_WIDTH = 560;
/** 收成一行时迷你条至少要这么宽；更窄的屏幕（翻盖 / 窄的外屏）上放不下，就一直是两行。 */
const MIN_COLLAPSED_MINI_WIDTH = 140;

/** 两颗胶囊此刻所在的那一栏（左边距与宽度）：小屏左右各留 margin，大屏限宽居中。 */
export const phoneDockFrame = (viewportWidth: number): { left: number; width: number } => {
    const width = Math.max(160, Math.min(PHONE_DOCK_MAX_WIDTH, viewportWidth - PHONE_DOCK.margin * 2));
    return { left: Math.max(0, (viewportWidth - width) / 2), width };
};

/** 这么宽的屏幕上两颗胶囊能不能收成一行（页签缩成四个图标、迷你条挪到它右边）。 */
export const canCollapsePhoneDock = (viewportWidth: number): boolean => (
    phoneDockFrame(viewportWidth).width - (PHONE_DOCK.collapsedTabWidth + PHONE_DOCK.gap) >= MIN_COLLAPSED_MINI_WIDTH
);

/**
 * 两颗胶囊（页签与迷你播放条）收起成一行 / 展开回两行时，尺寸与位置共用的过渡（照 iOS 26 底栏缩小的手感）：
 * 认得 CSS linear() 的 WebView 用一条弹簧曲线（response 0.42s、ζ 0.84，约 0.24s 走完 95%，过冲 0.7%，0.56s 落定）；
 * 旧 WebView（不认 linear()，整条 transition 会作废）退回原来的定长缓动。两颗胶囊用同一条，任何一帧间距都不变。
 */
const IOS_SPRING_EASE = 'linear(0, 0.0389, 0.1298, 0.2457, 0.3685, 0.4869, 0.5943, 0.6875, 0.7657, 0.8292, 0.8795, 0.9183, 0.9475, 0.9687, 0.9837, 0.9939, 1.0005, 1.0044, 1.0065, 1.0073, 1.0072, 1.0067, 1.0059, 1.005, 1.0041, 1.0033, 1.0026, 1.002, 1)';
const supportsLinearEasing = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    && CSS.supports('transition-timing-function', 'linear(0, 1)');
export const PHONE_DOCK_EASE = supportsLinearEasing ? IOS_SPRING_EASE : 'cubic-bezier(0.32, 0.72, 0, 1)';
export const PHONE_DOCK_MS = supportsLinearEasing ? 560 : 360;
/** 给几个属性拼同一条过渡（例：phoneDockTransition('width', 'bottom')）。 */
export const phoneDockTransition = (...properties: string[]): string => (
    properties.map(property => `${property} ${PHONE_DOCK_MS}ms ${PHONE_DOCK_EASE}`).join(', ')
);

/**
 * 底部四个页签的页面排成一条横带（主页 · 搜索 · 资料库 · 设置），换页签时整条带子平移过去：主页点资料库，
 * 带子往左走两页、中途经过搜索；回主页再往右走回来。动的只是每页的 translate（CSS 过渡，跑在合成线程），
 * 四页用同一条曲线、同一时长，任何一帧都首尾相接。曲线是临界阻尼弹簧（response 0.38s，不过冲：过冲会在页边
 * 露出邻页的一条），0.40s 走完 99%，0.55s 落定。
 */
export const PHONE_TAB_ORDER: readonly PhoneDockTab[] = ['home', 'search', 'library', 'settings'];
export const phoneTabIndex = (tab: PhoneDockTab): number => Math.max(0, PHONE_TAB_ORDER.indexOf(tab));
const PAGE_SPRING_EASE = 'linear(0, 0.0379, 0.1254, 0.2322, 0.3427, 0.4491, 0.5438, 0.6265, 0.6979, 0.7569, 0.8056, 0.8459, 0.878, 0.9038, 0.9247, 0.9411, 0.954, 0.9643, 0.9723, 0.9785, 0.9834, 0.9872, 0.9901, 0.9924, 0.9942, 0.9955, 0.9966, 0.9974, 0.998, 0.9985, 1)';
export const PHONE_TAB_SLIDE_MS = supportsLinearEasing ? 550 : 420;
export const PHONE_TAB_SLIDE_EASE = supportsLinearEasing ? PAGE_SPRING_EASE : 'cubic-bezier(0.25, 1, 0.5, 1)';
/** 某一页此刻该在的位置：在当前页右边的往右排，左边的往左排（整页宽为单位）；当前页 none。 */
export const phoneTabPageTranslate = (pageIndex: number, activeIndex: number): string => (
    pageIndex === activeIndex ? 'none' : `${(pageIndex - activeIndex) * 100}% 0`
);
export const phoneTabSlideTransition = (reduced: boolean): string => (
    reduced ? 'none' : `translate ${PHONE_TAB_SLIDE_MS}ms ${PHONE_TAB_SLIDE_EASE}`
);

/**
 * 两颗胶囊收起 / 展开的过渡。用定长的缓动而不是弹簧：这里动的是宽高和位置（每帧要重新排版、重算底下的模糊），
 * 弹簧的尾巴要拖半秒多，手机上那段就是一顿一顿的；280ms 收完。
 */
export const PHONE_DOCK_SPRING = { type: 'tween' as const, duration: 0.28, ease: [0.2, 0, 0, 1] as const };
