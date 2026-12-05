import { motionValue, useTransform, type MotionValue } from 'framer-motion';

// src/components/phone-player/phonePlayerMotion.ts
// 手机全屏播放抽屉（底层遮罩 z-[93] + 视觉舞台 z-[94] + 顶层 HUD z-[95] + 底栏迷你条跨层融合）
// 共用的唯一归一化 GPU 进度源：
// - phonePlayerProgress（0 = 收拢进底部迷你胶囊，1 = 展开为全屏播放页）：所有位移、缩放、圆角、
//   柔和淡入淡出与背景压暗全部由这一个 MotionValue 实时派生，底层视觉舞台与顶层 HUD 100% 像素锁步；
// - 物理参数对齐 iOS Apple Music 流体阻尼弹簧（约 450–500ms 丝滑落位），起步有分量、收尾如丝不突兀，
//   且支持半途随时打断、无缝衔接手指拖拽释放速度。

/** 缩放锚点位于底部迷你条胶囊正中（水平居中、距顶 88%），让卡片像从迷你条本身呼吸般绽放与收拢。 */
export const PHONE_PLAYER_TRANSFORM_ORIGIN = '50% 88%';

const getViewportHeight = (): number => (
    typeof window === 'undefined' ? 900 : Math.max(window.innerHeight, 640)
);

/** 卡片从迷你条区域绽放到全屏的垂直位移行程（px）：配合 0.84 缩放与 50% 88% 锚点，顶部正好从迷你条上方起势。 */
export const getPhoneDrawerTravelY = (): number => Math.round(getViewportHeight() * 0.54);

/** 全屏下拉手势 1:1 跟手行程（px）：与卡片顶边从 0 落回迷你条上方的实际像素行程精确一致。 */
export const getPhoneDrawerDragRange = (): number => Math.round(getViewportHeight() * 0.68);

/** 播放抽屉唯一的归一化进度：0 = 收拢于底部迷你胶囊，1 = 完全展开为全屏播放页。 */
export const phonePlayerProgress = motionValue(0);

/** 手指下拉释放时的归一化速度交接（负值 = 向下收起，单位：进度/秒），由 App.tsx 的关闭弹簧一次性消费。 */
let pendingReleaseVelocity = 0;

export const setPhoneDrawerReleaseVelocity = (velocity: number): void => {
    pendingReleaseVelocity = Number.isFinite(velocity) ? velocity : 0;
};

export const consumePhoneDrawerReleaseVelocity = (): number => {
    const v = pendingReleaseVelocity;
    pendingReleaseVelocity = 0;
    return v;
};

/** 类 iOS Apple Music 流体展开弹簧：有分量、无生硬顿挫、收尾丝滑优雅（约 460–500ms 落位）。 */
export const APPLE_PLAYER_OPEN_SPRING = {
    type: 'spring' as const,
    stiffness: 195,
    damping: 26.5,
    mass: 1,
    restDelta: 0.003,
    restSpeed: 0.015,
};

/** 类 iOS Apple Music 流体收拢弹簧：从容柔和地缩回底部迷你胶囊，自然承接手指甩动惯性。 */
export const APPLE_PLAYER_CLOSE_SPRING = {
    type: 'spring' as const,
    stiffness: 210,
    damping: 28,
    mass: 1,
    restDelta: 0.004,
    restSpeed: 0.02,
};

/** 下拉未达阈值时弹回全屏的柔和阻尼弹簧。 */
export const APPLE_PLAYER_SNAP_BACK_SPRING = {
    type: 'spring' as const,
    stiffness: 235,
    damping: 27.5,
    mass: 1,
    restDelta: 0.003,
    restSpeed: 0.015,
};

/** 手机版 Lattice 全屏滑进滑出（像素/百分比行程，不设极小 restDelta）。 */
export const APPLE_LATTICE_OPEN_SPRING = {
    type: 'spring' as const,
    stiffness: 205,
    damping: 27.5,
    mass: 1,
};

export const APPLE_LATTICE_CLOSE_SPRING = {
    type: 'spring' as const,
    stiffness: 220,
    damping: 29,
    mass: 1,
};

/** 底部子抽屉（歌词列表 / 队列 / 调校）弹簧参数。 */
export const APPLE_SHEET_SPRING = {
    type: 'spring' as const,
    stiffness: 320,
    damping: 33,
    mass: 0.9,
};

export type PhonePlayerCardMotion = {
    y: MotionValue<number>;
    scale: MotionValue<number>;
    borderRadius: MotionValue<number>;
    surfaceOpacity: MotionValue<number>;
    hudOpacity: MotionValue<number>;
    scrimOpacity: MotionValue<number>;
};

/** 视觉舞台（z-[94]）与 HUD（z-[95]）共享的 GPU 合成变换集合，保证双层在 120Hz 下零错位。 */
export const usePhonePlayerCardMotion = (reduced: boolean): PhonePlayerCardMotion => {
    const y = useTransform(phonePlayerProgress, p => (reduced ? 0 : (1 - p) * getPhoneDrawerTravelY()));
    const scale = useTransform(phonePlayerProgress, [0, 1], reduced ? [1, 1] : [0.84, 1]);
    const borderRadius = useTransform(phonePlayerProgress, [0, 0.35, 0.85, 1], reduced ? [0, 0, 0, 0] : [42, 38, 26, 0]);
    const surfaceOpacity = useTransform(phonePlayerProgress, [0, 0.16, 1], [0, 1, 1]);
    const hudOpacity = useTransform(phonePlayerProgress, [0, 0.22, 0.72, 1], reduced ? [0, 1, 1, 1] : [0, 0, 0.94, 1]);
    const scrimOpacity = useTransform(phonePlayerProgress, [0, 1], [0, 0.42]);
    return { y, scale, borderRadius, surfaceOpacity, hudOpacity, scrimOpacity };
};

/** 底部迷你条在播放卡片绽放/收拢时的平滑交叉淡出（纯 GPU opacity，零重排）。 */
export const usePhoneMiniPlayerOpacity = (): MotionValue<number> => (
    useTransform(phonePlayerProgress, [0, 0.2], [1, 0])
);

/** 轻微触觉震动提示（支持震动的安卓设备）。 */
export const triggerLightHaptic = (ms = 12): void => {
    try {
        navigator.vibrate?.(ms);
    } catch {
        // 忽略无震动权限或不支持的环境。
    }
};
