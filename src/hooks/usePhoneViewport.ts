import { useSyncExternalStore } from 'react';

// src/hooks/usePhoneViewport.ts
// 统一的手机屏幕形态判定：按短边（< 640px）识别手机，横竖屏切换不会把资料库、设置或停靠条误判回桌面侧栏。
// 列表界面（listLayout）、迷你播放条（dockedPlayerLayout）、视觉播放页（phonePlayerStore）共用这一套口径。

export const PHONE_SHORT_SIDE_PX = 640;

export type PhoneScreenShape = 'desktop' | 'portrait' | 'landscape';

export const readPhoneScreenShape = (): PhoneScreenShape => {
    if (typeof window === 'undefined') return 'desktop';
    const { innerWidth: width, innerHeight: height } = window;
    if (Math.min(width, height) >= PHONE_SHORT_SIDE_PX) return 'desktop';
    return width > height ? 'landscape' : 'portrait';
};

const subscribeViewport = (onChange: () => void): (() => void) => {
    if (typeof window === 'undefined') return () => undefined;
    window.addEventListener('resize', onChange);
    window.addEventListener('orientationchange', onChange);
    return () => {
        window.removeEventListener('resize', onChange);
        window.removeEventListener('orientationchange', onChange);
    };
};

/** 当前屏幕形态：桌面（短边 >= 640）、竖屏手机、横屏手机。 */
export const usePhoneScreenShape = (): PhoneScreenShape => (
    useSyncExternalStore(subscribeViewport, readPhoneScreenShape, () => 'desktop')
);

/** 当前是否按手机布局（横竖屏都算）。 */
export const useIsPhoneViewport = (): boolean => usePhoneScreenShape() !== 'desktop';
