import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';

// src/hooks/useLongPress.ts
// 移动端长按手势钩子：
// - 长按超过 460ms 触发回调并给出轻微触觉反馈；
// - 移动距离超过 10px 立即取消，避免干扰横向/纵向滑动；
// - 触发长按后自动吞掉松手时紧随其后的 click，防止误播放；
// - 同时兼容右键/长按 contextmenu，便于调试与辅助操作。

const LONG_PRESS_DELAY_MS = 460;
const MOVE_SLOP_PX = 10;

type LongPressBindings = {
    onPointerDown: (event: React.PointerEvent) => void;
    onPointerMove: (event: React.PointerEvent) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
    onContextMenu: (event: React.MouseEvent) => void;
    onClickCapture: (event: React.MouseEvent) => void;
};

export const useLongPress = (onLongPress?: () => void): LongPressBindings | undefined => {
    const timerRef = useRef<number | null>(null);
    const startRef = useRef<{ x: number; y: number } | null>(null);
    const firedRef = useRef(false);
    const callbackRef = useRef(onLongPress);
    callbackRef.current = onLongPress;

    const clearTimer = useCallback(() => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        startRef.current = null;
    }, []);

    useEffect(() => clearTimer, [clearTimer]);

    if (!onLongPress) return undefined;

    return {
        onPointerDown: (event) => {
            if (event.button !== 0 && event.pointerType === 'mouse') return;
            firedRef.current = false;
            startRef.current = { x: event.clientX, y: event.clientY };
            clearTimer();
            startRef.current = { x: event.clientX, y: event.clientY };
            timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                firedRef.current = true;
                try {
                    navigator.vibrate?.(16);
                } catch {
                    // 忽略不支持震动或被权限拒绝的环境。
                }
                callbackRef.current?.();
            }, LONG_PRESS_DELAY_MS);
        },
        onPointerMove: (event) => {
            const origin = startRef.current;
            if (!origin) return;
            if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > MOVE_SLOP_PX) {
                clearTimer();
            }
        },
        onPointerUp: () => {
            clearTimer();
        },
        onPointerCancel: () => {
            clearTimer();
        },
        onContextMenu: (event) => {
            event.preventDefault();
            clearTimer();
            if (!firedRef.current) {
                firedRef.current = true;
                callbackRef.current?.();
            }
        },
        onClickCapture: (event) => {
            if (!firedRef.current) return;
            firedRef.current = false;
            event.preventDefault();
            event.stopPropagation();
        },
    };
};
