import { useEffect } from 'react';
import { create } from 'zustand';
import { IS_ANDROID_WEBVIEW } from '../utils/platform';

// src/services/androidSystemBars.ts
// 安卓：状态栏和底部手势条照常显示，界面一直画到屏幕上下边（原生侧见 android/.../PhoneFitCutout.java）。
// 系统栏占的边由原生写进根元素的 --folia-safe-top / right / bottom / left（dp），这里在启动时补取一次，
// 再把数值放进 useSafeAreaStore，给要拿数字算位置的地方（底部胶囊的动画）用。状态栏图标的深浅跟着当前页面的背景走。
// 桌面没有这一层：变量退回 env(safe-area-inset-*)（androidPhoneFit.css），数值是 0。

type SafeArea = { top: number; right: number; bottom: number; left: number };

type SystemBarsPlugin = {
    setSystemBarColors?: (options: { color: string; light: boolean }) => Promise<unknown>;
    getSafeArea?: () => Promise<Partial<SafeArea>>;
    setSystemBarsHidden?: (options: { hidden: boolean }) => Promise<unknown>;
    setScreenOrientation?: (options: { mode: 'portrait' | 'auto' }) => Promise<unknown>;
};

/** 系统栏与挖孔占的边（px），没有系统栏的平台上全是 0。 */
export const useSafeAreaStore = create<SafeArea>(() => ({ top: 0, right: 0, bottom: 0, left: 0 }));

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** 从根元素的变量读一遍（原生改了变量会发 folia-safe-area 事件）。 */
const readSafeArea = (): void => {
    const style = getComputedStyle(document.documentElement);
    const next = Object.fromEntries(SIDES.map(side => [side, parseFloat(style.getPropertyValue(`--folia-safe-${side}`)) || 0])) as SafeArea;
    const current = useSafeAreaStore.getState();
    if (SIDES.some(side => current[side] !== next[side])) useSafeAreaStore.setState(next);
};

let installed = false;

/** 启动时调一次：取原生记着的安全区写进变量，之后跟着原生的推送更新数值。 */
export const installSafeArea = (): void => {
    if (installed || typeof window === 'undefined') return;
    installed = true;
    window.addEventListener('folia-safe-area', readSafeArea);
    readSafeArea();
    const target = IS_ANDROID_WEBVIEW ? plugin() : undefined;
    if (typeof target?.getSafeArea !== 'function') return;
    void target.getSafeArea().then(safe => {
        const root = document.documentElement.style;
        for (const side of SIDES) {
            const value = safe[side];
            if (typeof value === 'number' && Number.isFinite(value)) root.setProperty(`--folia-safe-${side}`, `${value}px`);
        }
        readSafeArea();
    }).catch(() => undefined);
};

const plugin = (): SystemBarsPlugin | undefined => (window as unknown as {
    Capacitor?: { Plugins?: { FoliaNative?: SystemBarsPlugin } };
}).Capacitor?.Plugins?.FoliaNative;

/** 任意 CSS 颜色 → #rrggbb 与它亮不亮；读不出来时返回 null。 */
export const resolveBarColor = (color: string): { hex: string; light: boolean } | null => {
    if (typeof document === 'undefined' || !color) return null;
    const probe = document.createElement('span');
    probe.style.color = color;
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const computed = getComputedStyle(probe).color;
    probe.remove();
    const parts = computed.match(/[\d.]+/g)?.map(Number);
    if (!parts || parts.length < 3) return null;
    const [red, green, blue] = parts;
    const hex = `#${[red, green, blue].map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
    // 相对亮度过半就当浅色背景：图标画深色。
    const light = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255 > 0.6;
    return { hex, light };
};

let lastSystemBarKey: string | null = null;
let lastSystemBarsHidden: boolean | null = false;
let lastScreenOrientation: 'portrait' | 'auto' | null = 'auto';

/** 把系统栏的底色设成 color（页面背景）；与上次一致时跳过原生 IPC，避免触发无意义的 relayoutWindow。 */
export const useAndroidSystemBars = (color: string | undefined): void => {
    useEffect(() => {
        if (!IS_ANDROID_WEBVIEW || !color) return;
        const resolved = resolveBarColor(color);
        const target = plugin();
        if (!resolved || typeof target?.setSystemBarColors !== 'function') return;
        const key = `${resolved.hex}:${resolved.light ? '1' : '0'}`;
        if (lastSystemBarKey === key) return;
        lastSystemBarKey = key;
        void target.setSystemBarColors({ color: resolved.hex, light: resolved.light }).catch(() => {
            if (lastSystemBarKey === key) lastSystemBarKey = null;
        });
    }, [color]);
};

/** 横屏播放页的全屏：藏起或放回状态栏和小白条（桌面上什么都不做；状态未变时不重复通知原生避免窗口重排闪烁）。 */
export const setAndroidSystemBarsHidden = (hidden: boolean): void => {
    if (!IS_ANDROID_WEBVIEW || lastSystemBarsHidden === hidden) return;
    lastSystemBarsHidden = hidden;
    void plugin()?.setSystemBarsHidden?.({ hidden }).catch(() => {
        if (lastSystemBarsHidden === hidden) lastSystemBarsHidden = null;
    });
};

/** 锁成竖屏（「退出横屏」）或交回系统跟着手机转（状态未变时不重复调用原生）。 */
export const setAndroidScreenOrientation = (mode: 'portrait' | 'auto'): void => {
    if (!IS_ANDROID_WEBVIEW || lastScreenOrientation === mode) return;
    lastScreenOrientation = mode;
    void plugin()?.setScreenOrientation?.({ mode }).catch(() => {
        if (lastScreenOrientation === mode) lastScreenOrientation = null;
    });
};
