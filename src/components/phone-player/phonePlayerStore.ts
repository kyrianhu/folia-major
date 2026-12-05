import { create } from 'zustand';
import { usePhoneScreenShape } from '../../hooks/usePhoneViewport';

// src/components/phone-player/phonePlayerStore.ts
// 手机全屏播放抽屉（PhoneNowPlaying + player-visual-surface）的状态：
// - drawerPhase 控制抽屉所处阶段（收起停泊 / 翻开中 / 已展开 / 手指拖动 / 收起中），
//   让视觉舞台与 HUD 严格同步可见性并在收起态以极低功耗休眠待命，打开零重建。

export type PhonePlayerSheet = 'none' | 'lyrics' | 'queue' | 'more';
export type PhoneDrawerPhase = 'closed' | 'opening' | 'open' | 'dragging' | 'closing';

type PhonePlayerState = {
    sheet: PhonePlayerSheet;
    drawerPhase: PhoneDrawerPhase;
    setSheet: (sheet: PhonePlayerSheet) => void;
    closeSheet: () => void;
    setDrawerPhase: (phase: PhoneDrawerPhase) => void;
};

export const usePhonePlayerStore = create<PhonePlayerState>(set => ({
    sheet: 'none',
    drawerPhase: 'closed',
    setSheet: sheet => set({ sheet }),
    closeSheet: () => set({ sheet: 'none' }),
    setDrawerPhase: drawerPhase => set({ drawerPhase }),
}));

export { usePhoneScreenShape };

/** 播放页是否使用移动端 Folia 视觉覆盖层：所有手机视口（横竖屏、三套资料库界面统一）。 */
export const usePhonePlayerInUse = (): boolean => usePhoneScreenShape() !== 'desktop';
