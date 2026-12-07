import { cancelFrame, frame, frameData, motionValue, useTransform, type MotionValue } from 'framer-motion';
import { useSafeAreaStore } from '../../services/androidSystemBars';
import { PHONE_DOCK, phoneDockFrame } from '../../stores/usePhoneDockStore';

// src/components/phone-player/phonePlayerMotion.ts
// 手机全屏播放页的展开 / 收起（照 iOS 26 Apple Music 录屏逐帧对的）：
// - 播放页是一张卡片，从底部迷你胶囊「本身」长出来：卡片的上下左右四条边与圆角，都从迷你胶囊此刻在屏幕上的位置
//   （展开或收起成一行的两种样子都量 DOM）线性插值到整屏，四条边共用同一个弹簧进度，所以像胶囊被拉成整页；
//   收起时原路缩回胶囊。底下的页面只压暗、不缩小（iOS 26 就是这样）。
// - 卡片的形状用 clip-path 裁（不缩放卡片，里面的字与视觉不会被拉变形）；内容整体跟着卡片上沿平移，
//   再按卡片宽度等比缩一点，和录屏里一样：底下的播控是被推出屏幕底边再随卡片落定滑上来的。
// - 展开开头 / 收起末尾，卡片上沿显示迷你条那一行（歌名、播放、下一首）并淡出 / 淡入；
//   整页的 HUD 在后半程淡入。弹簧参数按录屏的时长取（约 0.22s 到位，几乎不过冲）。
// - phonePlayerProgress 是唯一的进度源：0 = 就是迷你胶囊，1 = 整屏。视觉舞台（z-[94]）与 HUD（z-[95]）都从它派生，
//   下拉手势直接写它（卡片上沿 1:1 跟手），松手把速度交给收起弹簧。

/** 播放页卡片在飞行中的圆角（px）：与手机屏幕圆角相近；到整屏（进度 1）时去掉裁切。 */
const CARD_RADIUS = 34;

type CardRect = { left: number; top: number; right: number; bottom: number; radius: number };

const viewport = (): { width: number; height: number } => (
    typeof window === 'undefined'
        ? { width: 390, height: 844 }
        : { width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) }
);

/** 量不到迷你胶囊时（还没画出来）按底栏的固定尺寸推算它展开时的位置。 */
const fallbackOrigin = (): CardRect => {
    const { width, height } = viewport();
    const safeBottom = useSafeAreaStore.getState().bottom;
    const bottom = height - (safeBottom + PHONE_DOCK.bottomGap + PHONE_DOCK.tabHeight + PHONE_DOCK.gap);
    const frame = phoneDockFrame(width);
    return {
        left: frame.left,
        right: frame.left + frame.width,
        top: bottom - PHONE_DOCK.miniHeight,
        bottom,
        radius: PHONE_DOCK.miniHeight / 2,
    };
};

let origin: CardRect | null = null;

/**
 * 记下迷你胶囊此刻在屏幕上的位置，作为卡片展开的起点、收起的终点。展开和收起开始前各量一次
 * （胶囊可能正收成一行、贴在页签旁边），量不到就用推算的位置。
 */
export const capturePhonePlayerOrigin = (): void => {
    if (typeof document === 'undefined') return;
    const mini = document.querySelector('[data-docked-player-phone]');
    const box = mini?.getBoundingClientRect();
    const { height } = viewport();
    // 胶囊收成一行时盒子不变、用 clip-path 裁出可见的那一块（PhoneMiniPlayer 把裁掉的量写在 data-clip-*）。
    const clipLeft = Number(mini?.getAttribute('data-clip-left') ?? 0) || 0;
    const clipY = Number(mini?.getAttribute('data-clip-y') ?? 0) || 0;
    const rect = box && {
        left: box.left + clipLeft, right: box.right, top: box.top + clipY, bottom: box.bottom - clipY,
    };
    origin = rect && rect.right - rect.left > 40 && rect.bottom - rect.top > 20 && rect.top > 0 && rect.bottom <= height + 1
        ? { ...rect, radius: (rect.bottom - rect.top) / 2 }
        : fallbackOrigin();
};

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);
const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

/**
 * 进度最前面这一小段（0–3%）卡片就停在迷你胶囊上、不动，只在这里和胶囊交叉淡入淡出：
 * 弹簧收尾很慢，若一路插值到 0，卡片上沿那行迷你条会在胶囊上方几十像素处和胶囊自己的字叠成两行（真机录屏里看得到）。
 */
const HANDOFF_PROGRESS = 0.03;

/** 进度 p 时卡片在屏幕上的矩形（四条边各自从迷你胶囊线性插值到整屏）。 */
export const phonePlayerCardRect = (progress: number): CardRect => {
    const from = origin ?? fallbackOrigin();
    const { width, height } = viewport();
    const t = clamp01((progress - HANDOFF_PROGRESS) / (1 - HANDOFF_PROGRESS));
    return {
        left: mix(from.left, 0, t),
        top: mix(from.top, 0, t),
        right: mix(from.right, width, t),
        bottom: mix(from.bottom, height, t),
        radius: t >= 0.999 ? 0 : mix(from.radius, CARD_RADIUS, clamp01(t / 0.4)),
    };
};

const cardClipPath = (progress: number): string => {
    // 始终保持在 inset(...) 裁切空间内（全屏时为 0 边距直角矩形，Chromium 走零开销 scissor 快路径），
    // 不在展开落定 / 开始收起瞬间切换为 'none'，彻底消除 Android WebView 重建 RenderPass 造成的单帧闪烁。
    if (progress >= 0.999) return 'inset(0px 0px 0px 0px round 0px)';
    const { width, height } = viewport();
    const rect = phonePlayerCardRect(progress);
    const top = Math.max(0, rect.top);
    const left = Math.max(0, rect.left);
    const right = Math.max(0, width - rect.right);
    const bottom = Math.max(0, height - rect.bottom);
    return `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round ${rect.radius.toFixed(1)}px)`;
};

/** 下拉 / 上划手势的跟手行程（px）：卡片上沿从屏幕顶回到迷你胶囊上沿的距离，手指移多少上沿就移多少。 */
export const getPhoneDrawerDragRange = (): number => {
    const from = origin ?? fallbackOrigin();
    return Math.max(240, from.top / (1 - HANDOFF_PROGRESS));
};

/** 播放抽屉唯一的归一化进度：0 = 就是底部迷你胶囊，1 = 完全展开为全屏播放页。 */
export const phonePlayerProgress = motionValue(0);

/** 手指松开时的归一化速度交接（负值 = 下拉收起，正值 = 从迷你胶囊上划打开；单位：进度/秒），由 App.tsx 的开 / 合弹簧一次性消费。 */
let pendingReleaseVelocity = 0;

export const setPhoneDrawerReleaseVelocity = (velocity: number): void => {
    pendingReleaseVelocity = Number.isFinite(velocity) ? velocity : 0;
};

export const consumePhoneDrawerReleaseVelocity = (): number => {
    const v = pendingReleaseVelocity;
    pendingReleaseVelocity = 0;
    return v;
};

// 弹簧按 iOS 的 response / dampingFraction 换算（stiffness = (2π / response)²，damping = 4π·ζ / response，质量 1）。
// 录屏里展开约 0.22s、收起约 0.23s 到位，几乎看不出过冲。

/** 展开：response 0.32s、ζ 0.86。 */
export const APPLE_PLAYER_OPEN_SPRING = {
    type: 'spring' as const,
    stiffness: 385,
    damping: 33.8,
    mass: 1,
    restDelta: 0.002,
    restSpeed: 0.02,
};

/** 收起：response 0.33s、ζ 0.9，接手指甩动的速度。 */
export const APPLE_PLAYER_CLOSE_SPRING = {
    type: 'spring' as const,
    stiffness: 362,
    damping: 34.3,
    mass: 1,
    restDelta: 0.002,
    restSpeed: 0.02,
};

/** 下拉没到阈值时弹回整屏：response 0.3s、ζ 0.9。 */
export const APPLE_PLAYER_SNAP_BACK_SPRING = {
    type: 'spring' as const,
    stiffness: 438,
    damping: 37.7,
    mass: 1,
    restDelta: 0.002,
    restSpeed: 0.02,
};

type ProgressSpring = { stiffness: number; damping: number; mass: number; restDelta?: number; restSpeed?: number };
export type PhonePlayerProgressAnimation = { stop: () => void };

/** 此刻在推 phonePlayerProgress 的那条弹簧：同一时刻只能有一条（新的一条开始、手指按住拖动时，旧的先停）。 */
let activeProgressAnimation: PhonePlayerProgressAnimation | null = null;

/** 停下正在推进度的弹簧（手指接手时）。 */
export const stopPhonePlayerProgressAnimation = (): void => {
    activeProgressAnimation?.stop();
    activeProgressAnimation = null;
};

/** 一帧最多往前推这么多毫秒：主线程卡了一下（比如打开时挂载 HUD），动画只是慢一点，不会一下子跳过开头那一段。 */
const MAX_FRAME_STEP_MS = 34;

/**
 * 用弹簧把 phonePlayerProgress 推到 to。和 framer-motion 的 animate 不同，这里按帧积分（每帧的时长有上限），
 * 不按挂钟算：打开播放页那一帧再慢，第一帧画出来的也是刚离开迷你胶囊的样子，而不是直接跳到半开。
 * 走 framer-motion 的帧循环（原生 rAF，不受可视化限帧影响），与读这个进度的样式同一帧写入。
 */
export const springPhonePlayerProgress = (
    to: number,
    spring: ProgressSpring,
    options: { velocity?: number; onComplete?: () => void } = {},
): PhonePlayerProgressAnimation => {
    stopPhonePlayerProgressAnimation();
    let x = phonePlayerProgress.get();
    let v = options.velocity ?? phonePlayerProgress.getVelocity();
    if (!Number.isFinite(v)) v = 0;
    const restDelta = spring.restDelta ?? 0.002;
    const restSpeed = spring.restSpeed ?? 0.02;
    let stopped = false;
    const step = () => {
        if (stopped) return;
        const elapsedMs = Math.min(MAX_FRAME_STEP_MS, Math.max(1, frameData.delta || 16.7));
        const substeps = Math.ceil(elapsedMs / 2);
        const h = elapsedMs / substeps / 1000;
        for (let i = 0; i < substeps; i += 1) {
            const acceleration = (-spring.stiffness * (x - to) - spring.damping * v) / spring.mass;
            v += acceleration * h;
            x += v * h;
        }
        if (Math.abs(x - to) < restDelta && Math.abs(v) < restSpeed) {
            stopped = true;
            cancelFrame(step);
            phonePlayerProgress.set(to);
            options.onComplete?.();
            return;
        }
        phonePlayerProgress.set(x);
    };
    frame.update(step, true);
    const animation: PhonePlayerProgressAnimation = {
        stop: () => {
            if (stopped) return;
            stopped = true;
            cancelFrame(step);
        },
    };
    activeProgressAnimation = animation;
    return animation;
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
    /** 卡片形状（整屏时是 none）。 */
    clipPath: MotionValue<string>;
    /** 卡片里的内容跟着卡片上沿平移、按卡片宽度等比缩放（原点在内容顶边正中）。 */
    contentY: MotionValue<number>;
    contentScale: MotionValue<number>;
    surfaceOpacity: MotionValue<number>;
    hudOpacity: MotionValue<number>;
    /** 卡片上沿那一行迷你条内容（展开开头淡出、收起末尾淡入）。 */
    ghostOpacity: MotionValue<number>;
    scrimOpacity: MotionValue<number>;
};

/** 视觉舞台（z-[94]）与 HUD（z-[95]）共用的那一套：都从 phonePlayerProgress 派生，两层逐帧对齐。
 *  settledOpen 仅在抽屉完全落定于展开态时为 true：飞行途中保持在 inset(...) 裁切空间内，
 *  避免 Android WebView 在 clip-path: inset(...) ↔ none 切换瞬间重建合成 RenderPass 造成单帧闪烁。 */
export const usePhonePlayerCardMotion = (reduced: boolean, _settledOpen = false): PhonePlayerCardMotion => {
    const clipPath = useTransform(phonePlayerProgress, p => (reduced ? 'none' : cardClipPath(p)));
    const contentY = useTransform(phonePlayerProgress, p => (reduced ? 0 : Math.max(0, phonePlayerCardRect(p).top)));
    const contentScale = useTransform(phonePlayerProgress, p => {
        if (reduced) return 1;
        const rect = phonePlayerCardRect(p);
        return Math.min(1, Math.max(0.5, (rect.right - rect.left) / viewport().width));
    });
    const surfaceOpacity = useTransform(phonePlayerProgress, reduced ? [0, 0.1] : [0, HANDOFF_PROGRESS], [0, 1]);
    const hudOpacity = useTransform(phonePlayerProgress, reduced ? [0, 1] : [0.4, 0.85], [0, 1]);
    // 卡片上那行迷你条：交接段里随卡片一起淡入（与胶囊位置完全重合），展开到一半前淡出。
    const ghostOpacity = useTransform(phonePlayerProgress, [0, HANDOFF_PROGRESS, 0.12, 0.5], reduced ? [0, 0, 0, 0] : [0, 1, 1, 0]);
    const scrimOpacity = useTransform(phonePlayerProgress, [0, 1], [0, 0.3]);
    return { clipPath, contentY, contentScale, surfaceOpacity, hudOpacity, ghostOpacity, scrimOpacity };
};

/** 底部迷你胶囊：卡片从它长出来时让给卡片（卡片开头那一行接着画它的内容），收回来时再接上。 */
export const usePhoneMiniPlayerOpacity = (): MotionValue<number> => (
    useTransform(phonePlayerProgress, [0, HANDOFF_PROGRESS], [1, 0])
);

/** 轻微触觉震动提示（支持震动的安卓设备）。 */
export const triggerLightHaptic = (ms = 12): void => {
    try {
        navigator.vibrate?.(ms);
    } catch {
        // 忽略无震动权限或不支持的环境。
    }
};
