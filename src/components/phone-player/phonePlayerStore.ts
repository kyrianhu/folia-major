import { create } from 'zustand';
import { usePhoneScreenShape } from '../../hooks/usePhoneViewport';
import { useUsesDockedPlayerBar } from '../docked-player/dockedPlayerLayout';

// src/components/phone-player/phonePlayerStore.ts
// 手机视觉播放页（PhoneNowPlaying）的抽屉状态。
// 类 Apple Music 封面页已移除：进入播放页直接就是 Folia 视觉主舞台（SceneHost 始终保持挂载，
// 打开歌词列表 / 待播队列 / 调校抽屉时绝不卸载 WebGL 上下文）。

export type PhonePlayerSheet = 'none' | 'lyrics' | 'queue' | 'more';

type PhonePlayerState = {
    sheet: PhonePlayerSheet;
    setSheet: (sheet: PhonePlayerSheet) => void;
    closeSheet: () => void;
};

export const usePhonePlayerStore = create<PhonePlayerState>(set => ({
    sheet: 'none',
    setSheet: sheet => set({ sheet }),
    closeSheet: () => set({ sheet: 'none' }),
}));

export { usePhoneScreenShape };

/** 播放页是否使用移动端 Folia 视觉覆盖层：列表界面（停靠播放条）且为手机（横竖屏都算）。 */
export const usePhonePlayerInUse = (): boolean => {
    const docked = useUsesDockedPlayerBar();
    const shape = usePhoneScreenShape();
    return docked && shape !== 'desktop';
};
