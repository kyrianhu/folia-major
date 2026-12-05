import { motionValue } from 'framer-motion';

// src/components/phone-player/phonePlayerMotion.ts
// 手机全屏播放抽屉（底层视觉舞台 z-[94] + 顶层 HUD z-[95]）共用的唯一 GPU 位移源：
// - 整个播放页作为浮在底部四页签（主页 / 搜索 / 资料库 / 设置）之上的抽屉层，打开、拖动与关闭
//   全部只驱动同一个 phonePlayerSheetY（0 = 展开全屏，closedY = 收在屏底），两层像素级完全锁步，
//   杜绝任何脱节、闪烁或双弹簧打架；
// - 运动曲线采用安卓桌面应用抽屉同源的 Material 3 Emphasized 曲线：起步利落、落位顺滑无拖尾。

export const getPhoneDrawerClosedY = (): number => (
    typeof window === 'undefined' ? 900 : Math.max(window.innerHeight, 640)
);

/** 播放抽屉唯一的垂直位移（px）：0 为完全展开，>= window.innerHeight 为完全收在屏底。 */
export const phonePlayerSheetY = motionValue(getPhoneDrawerClosedY());

/** 安卓桌面应用抽屉翻上来：Material 3 Emphasized Decelerate（起步爆发、落位如丝）。 */
export const ANDROID_DRAWER_OPEN = {
    type: 'tween' as const,
    duration: 0.32,
    ease: [0.05, 0.7, 0.1, 1] as const,
};

/** 安卓桌面应用抽屉收下去：干脆利落、无回弹拖尾。 */
export const ANDROID_DRAWER_CLOSE = {
    type: 'tween' as const,
    duration: 0.24,
    ease: [0.3, 0, 0.8, 0.15] as const,
};

/** 未拉到位时的顺滑回位曲线。 */
export const ANDROID_DRAWER_SNAP_BACK = {
    type: 'tween' as const,
    duration: 0.22,
    ease: [0.2, 0, 0, 1] as const,
};

/** 底部子抽屉（歌词列表 / 队列 / 调校）与手机版 Lattice 弹簧参数。 */
export const APPLE_PLAYER_OPEN_SPRING = {
    type: 'tween' as const,
    duration: 0.32,
    ease: [0.05, 0.7, 0.1, 1] as const,
};

export const APPLE_PLAYER_CLOSE_SPRING = {
    type: 'tween' as const,
    duration: 0.24,
    ease: [0.3, 0, 0.8, 0.15] as const,
};

export const APPLE_SHEET_SPRING = {
    type: 'spring' as const,
    stiffness: 340,
    damping: 34,
    mass: 0.85,
};

/** 交互下拉跟手映射：1:1 紧贴手指，上拉锁住防止越界。 */
export const applyPlayerPullDamping = (rawDy: number): number => {
    if (rawDy <= 0) return 0;
    return rawDy;
};

/** 轻微触觉震动提示（支持震动的安卓设备）。 */
export const triggerLightHaptic = (ms = 12): void => {
    try {
        navigator.vibrate?.(ms);
    } catch {
        // 忽略无震动权限或不支持的环境。
    }
};
