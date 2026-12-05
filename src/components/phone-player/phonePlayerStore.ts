import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { useUsesDockedPlayerBar } from '../docked-player/dockedPlayerLayout';

// src/components/phone-player/phonePlayerStore.ts
// 手机播放页（PhoneNowPlaying）的状态：中间放封面、歌词还是待播清单。「歌词」就是 Folia 的歌词动画（visualizer）：
// 这时 App 才挂 visualizer，播放页变透明、只留几颗胶囊；放封面和清单时 visualizer 被整页盖住，不挂。
// 横屏的手机一律是歌词动画全屏（点一下才露出胶囊）。

export type PhonePlayerPane = 'artwork' | 'lyrics' | 'queue';

type PhonePlayerState = {
    pane: PhonePlayerPane;
    setPane: (pane: PhonePlayerPane) => void;
};

export const usePhonePlayerStore = create<PhonePlayerState>(set => ({
    pane: 'artwork',
    setPane: pane => set({ pane }),
}));

/** 短边窄于它的是手机（竖着、横着都算）。和列表界面的手机断点同一个数。 */
const PHONE_SHORT_SIDE = 640;

type ScreenShape = 'desktop' | 'portrait' | 'landscape';

const readShape = (): ScreenShape => {
    if (typeof window === 'undefined') return 'desktop';
    const { innerWidth: width, innerHeight: height } = window;
    if (Math.min(width, height) >= PHONE_SHORT_SIDE) return 'desktop';
    return width > height ? 'landscape' : 'portrait';
};

const subscribeShape = (onChange: () => void): (() => void) => {
    window.addEventListener('resize', onChange);
    window.addEventListener('orientationchange', onChange);
    return () => {
        window.removeEventListener('resize', onChange);
        window.removeEventListener('orientationchange', onChange);
    };
};

/** 这块屏幕：桌面（不是手机）、竖着的手机、横着的手机。 */
export const usePhoneScreenShape = (): ScreenShape => useSyncExternalStore(subscribeShape, readShape, () => 'desktop');

/** 播放页用不用手机这一版：列表界面（停靠播放条）且是手机（横屏也算）。 */
export const usePhonePlayerInUse = (): boolean => {
    const docked = useUsesDockedPlayerBar();
    const shape = usePhoneScreenShape();
    return docked && shape !== 'desktop';
};

/** 手机播放页把原来的歌词动画整页盖住了（放着封面或清单，竖屏）：App 不必挂 visualizer。 */
export const usePhonePlayerCoversVisualizer = (): boolean => {
    const inUse = usePhonePlayerInUse();
    const shape = usePhoneScreenShape();
    const pane = usePhonePlayerStore(state => state.pane);
    return inUse && shape === 'portrait' && pane !== 'lyrics';
};
