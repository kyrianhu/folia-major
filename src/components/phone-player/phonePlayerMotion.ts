import { motionValue } from 'framer-motion';

// src/components/phone-player/phonePlayerMotion.ts
// 手机视觉播放页与底层视觉舞台共享的物理弹簧参数与交互拖拽值（类 iOS / Apple Music 手感）：
// - 展开与收起采用有阻尼质量的弹簧而非死板的短时线性缓动，杜绝「傻快」；
// - 共享 phonePlayerDragY（MotionValue）让手势下拉时视觉舞台（z-[94]）与 HUD（z-[95]）像素级同步跟手，零 React 重渲染。

export const phonePlayerDragY = motionValue(0);

/** 类 Apple Music 播放页展开弹簧：起步利落、中段顺滑、收尾平稳无拖泥带水（~360ms）。 */
export const APPLE_PLAYER_OPEN_SPRING = {
    type: 'spring' as const,
    stiffness: 310,
    damping: 32,
    mass: 0.88,
};

/** 类 Apple Music 播放页收起弹簧：跟手回落、无过冲（~320ms）。 */
export const APPLE_PLAYER_CLOSE_SPRING = {
    type: 'spring' as const,
    stiffness: 340,
    damping: 34,
    mass: 0.85,
};

/** 底部抽屉弹簧：有重量感、自然落位。 */
export const APPLE_SHEET_SPRING = {
    type: 'spring' as const,
    stiffness: 320,
    damping: 32,
    mass: 0.88,
};

/** 未拉到位时的阻尼回弹弹簧。 */
export const APPLE_SNAP_BACK_SPRING = {
    type: 'spring' as const,
    stiffness: 400,
    damping: 34,
    mass: 0.82,
};

/** 交互下拉阻尼映射：往上拉强橡皮筋锁住，往下拉 1:1 跟手并在拉远后柔和加重阻尼。 */
export const applyPlayerPullDamping = (rawDy: number): number => {
    if (rawDy <= 0) return rawDy * 0.14;
    if (rawDy <= 240) return rawDy * 0.94;
    return 240 * 0.94 + (rawDy - 240) * 0.68;
};

/** 轻微触觉震动提示（支持震动的安卓设备）。 */
export const triggerLightHaptic = (ms = 12): void => {
    try {
        navigator.vibrate?.(ms);
    } catch {
        // 忽略无震动权限或不支持的环境。
    }
};
