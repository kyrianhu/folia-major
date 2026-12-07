import { useSyncExternalStore } from 'react';
import { IS_ANDROID_WEBVIEW } from '../utils/platform';

// src/hooks/usePhoneViewport.ts
// 统一的手机屏幕形态判定。列表界面（listLayout）、迷你播放条（dockedPlayerLayout）、视觉播放页（phonePlayerStore）共用这一套口径。
// - 桌面 / 浏览器：按短边（< 640px）识别手机，横竖屏切换不会把资料库、设置或停靠条误判回桌面侧栏。
// - 安卓：一律是触屏的手机外壳（底部页签、迷你条、全屏播放页）。折叠屏展开后的内屏短边有 650–900px，原来按 640 一刀切会
//   在展开 / 合上的瞬间整个换成桌面界面（侧栏、桌面播放页），现在只换「尺寸档」（usePhoneSizeClass），外壳不变。

export const PHONE_SHORT_SIDE_PX = 640;

/** 短边达到它算大屏（折叠屏内屏、平板），与安卓的 sw600dp 同一个数。 */
export const PHONE_EXPANDED_SHORT_SIDE_PX = 600;
/** 窄于它算窄屏（折叠屏外屏里最窄的一档、翻盖外屏）：底栏不收成一行等。 */
export const PHONE_NARROW_WIDTH_PX = 340;

/** 开发版 `?phoneShell`：大窗口也用手机外壳（像安卓的折叠屏内屏、平板），在桌面浏览器里看这些排法。正式版里恒为 false。 */
const readForcesPhoneShell = (): boolean => {
    if (!import.meta.env.DEV) return false;
    try {
        // 测试里的替身 window 可能没有 location。
        return typeof window !== 'undefined' && new URLSearchParams(window.location?.search ?? '').has('phoneShell');
    } catch {
        return false;
    }
};
const forcesPhoneShell = readForcesPhoneShell();

const ALWAYS_PHONE_SHELL = IS_ANDROID_WEBVIEW || forcesPhoneShell;

export type PhoneScreenShape = 'desktop' | 'portrait' | 'landscape';

export const readPhoneScreenShape = (): PhoneScreenShape => {
    if (typeof window === 'undefined') return 'desktop';
    const { innerWidth: width, innerHeight: height } = window;
    if (!ALWAYS_PHONE_SHELL && Math.min(width, height) >= PHONE_SHORT_SIDE_PX) return 'desktop';
    return width > height ? 'landscape' : 'portrait';
};

/**
 * 手机外壳里的尺寸档：
 * - narrow：宽度 < 340（翻盖 / 部分折叠屏的外屏）；
 * - compact：普通手机、折叠屏外屏；
 * - expanded：短边 >= 600（折叠屏展开的内屏、平板），内容居中限宽，不铺满。
 */
export type PhoneSizeClass = 'narrow' | 'compact' | 'expanded';

export const readPhoneSizeClass = (): PhoneSizeClass => {
    if (typeof window === 'undefined') return 'compact';
    const { innerWidth: width, innerHeight: height } = window;
    if (Math.min(width, height) >= PHONE_EXPANDED_SHORT_SIDE_PX) return 'expanded';
    if (width < PHONE_NARROW_WIDTH_PX) return 'narrow';
    return 'compact';
};

const readViewportWidth = (): number => (typeof window === 'undefined' ? 390 : window.innerWidth);

const viewportListeners = new Set<() => void>();
let viewportBound = false;

const notifyViewportListeners = (): void => {
    viewportListeners.forEach(listener => listener());
};

const subscribeViewport = (onChange: () => void): (() => void) => {
    if (typeof window === 'undefined') return () => undefined;
    viewportListeners.add(onChange);
    if (!viewportBound) {
        viewportBound = true;
        window.addEventListener('resize', notifyViewportListeners, { passive: true });
        window.addEventListener('orientationchange', notifyViewportListeners, { passive: true });
    }
    return () => {
        viewportListeners.delete(onChange);
        if (viewportListeners.size === 0 && viewportBound) {
            viewportBound = false;
            window.removeEventListener('resize', notifyViewportListeners);
            window.removeEventListener('orientationchange', notifyViewportListeners);
        }
    };
};

/** 共享视口宽度订阅（全局只挂一套 resize / orientationchange 监听，消除底栏/迷你条等处重复监听）。 */
export const useViewportWidth = (): number => (
    useSyncExternalStore(subscribeViewport, readViewportWidth, () => 390)
);

/** 当前屏幕形态：桌面（短边 >= 640，安卓上没有）、竖屏手机、横屏手机。 */
export const usePhoneScreenShape = (): PhoneScreenShape => (
    useSyncExternalStore(subscribeViewport, readPhoneScreenShape, () => 'desktop')
);

/** 当前是否按手机布局（横竖屏都算）。 */
export const useIsPhoneViewport = (): boolean => usePhoneScreenShape() !== 'desktop';

/** 手机外壳里的尺寸档（折叠屏合上 / 展开时跟着变）。 */
export const usePhoneSizeClass = (): PhoneSizeClass => (
    useSyncExternalStore(subscribeViewport, readPhoneSizeClass, () => 'compact')
);
