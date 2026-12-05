import { create } from 'zustand';
import { usePhoneScreenShape } from '../../hooks/usePhoneViewport';

// src/components/phone-player/phonePlayerStore.ts
// 手机视觉播放页（PhoneNowPlaying）的抽屉状态。
// 类 Apple Music 封面页已移除：进入播放页直接就是 Folia 视觉主舞台（SceneHost 始终保持挂载，
// 打开歌词列表 / 待播队列 / 调校抽屉时绝不卸载 WebGL 上下文）。
// 无论资料库选择「列表」「网格」还是「布拉维晶格」，手机视口统一进入同一套 Folia 视觉播放页。

export type PhonePlayerSheet = 'none' | 'lyrics' | 'queue' | 'more';

type PhonePlayerState = {
    sheet: PhonePlayerSheet;
    dragging: boolean;
    /** 本次关闭是否由跟手下拉手势一路拖出屏幕完成（避免再叠一次重复的退出动画）。 */
    dismissedByPull: boolean;
    setSheet: (sheet: PhonePlayerSheet) => void;
    closeSheet: () => void;
    setDragging: (dragging: boolean) => void;
    setDismissedByPull: (dismissed: boolean) => void;
};

export const usePhonePlayerStore = create<PhonePlayerState>(set => ({
    sheet: 'none',
    dragging: false,
    dismissedByPull: false,
    setSheet: sheet => set({ sheet }),
    closeSheet: () => set({ sheet: 'none' }),
    setDragging: dragging => set({ dragging }),
    setDismissedByPull: dismissedByPull => set({ dismissedByPull }),
}));

export { usePhoneScreenShape };

/** 播放页是否使用移动端 Folia 视觉覆盖层：所有手机视口（横竖屏、三套资料库界面统一）。 */
export const usePhonePlayerInUse = (): boolean => usePhoneScreenShape() !== 'desktop';
