import type { Transition, Variants } from 'framer-motion';

// src/library/suites/list/phone/phoneMotion.ts
// 手机排法的过渡，照 Material 3 的做法：换页签是淡入淡出（ListHome 里，去过的页签留着不卸），进出一层是「同轴滑动」（shared axis X），
// 曲线用 emphasized decelerate / accelerate；胶囊里的小光点用弹簧。系统开了「减少动态效果」时只淡入淡出。

/** 类 iOS / Apple Music 流体缓出与收起曲线。 */
export const EASE_DECELERATE = [0.28, 0.84, 0.42, 1] as const;
export const EASE_ACCELERATE = [0.32, 0.72, 0, 1] as const;

export const PHONE_SPRING: Transition = { type: 'spring', stiffness: 310, damping: 32, mass: 0.9 };

/** 进出一层：direction 1 是往里走（新的从右边来），-1 是退回来。 */
export const sharedAxisX = (reduced: boolean): Variants => ({
    initial: (direction: number) => ({ opacity: 0, x: reduced ? 0 : 44 * direction }),
    animate: { opacity: 1, x: 0, transition: reduced ? { duration: 0.12 } : { type: 'spring', stiffness: 300, damping: 32, mass: 0.9 } },
    exit: (direction: number) => ({ opacity: 0, x: reduced ? 0 : -44 * direction, transition: { duration: reduced ? 0.1 : 0.24, ease: EASE_ACCELERATE } }),
});
