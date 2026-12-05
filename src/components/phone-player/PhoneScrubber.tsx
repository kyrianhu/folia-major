import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMotionValueEvent, type MotionValue } from 'framer-motion';

// src/components/phone-player/PhoneScrubber.tsx
// 手机视觉播放页的 GPU 合成进度条：
// - 填充层改用 transform: scaleX(...)（transform-origin: left），每帧 0 Layout / 0 Paint；
// - 轨道按住变粗用 transform: scaleY(0.45 → 1)，零重排；
// - 修复切歌后 max 变化时的闭包陈旧问题（通过 maxRef 实时读取）；
// - 拖动过程仅用 isDragging 布尔值控制样式，不随 pointermove 高频触发 React 重渲染。

const formatTime = (seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const whole = Math.floor(seconds);
    const minutes = Math.floor(whole / 60);
    return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
};

type ScrubberProps = {
    value: MotionValue<number>;
    max: number;
    onCommit: (value: number) => void;
    /** 拖动过程中的实时预览跳转（仅在已缓冲区域内触发，避免远端流反复重连）。 */
    onScrub?: (value: number) => void;
    disabled?: boolean;
    label: string;
    showTimes?: boolean;
    className?: string;
    /** 拖动开始 / 结束通知外层（例如拖动时暂停 HUD 自动隐藏）。 */
    onDragStateChange?: (dragging: boolean) => void;
    /** 浅色视觉背景下的深色墨水模式。 */
    lightSurface?: boolean;
};

const OPTIMISTIC_SEEK_HOLD_MS = 850;
const SCRUB_PREVIEW_INTERVAL_MS = 110;

export const PhoneScrubber: React.FC<ScrubberProps> = ({
    value,
    max,
    onCommit,
    onScrub,
    disabled = false,
    label,
    showTimes = true,
    className = '',
    onDragStateChange,
    lightSurface = false,
}) => {
    const trackRef = useRef<HTMLDivElement>(null);
    const fillRef = useRef<HTMLDivElement>(null);
    const elapsedRef = useRef<HTMLSpanElement>(null);
    const remainingRef = useRef<HTMLSpanElement>(null);
    const maxRef = useRef(max);
    maxRef.current = max;
    const dragRef = useRef<number | null>(null);
    const pendingSeekRef = useRef<{ target: number; until: number } | null>(null);
    const lastScrubSentAtRef = useRef(0);
    const lastElapsedText = useRef('');
    const lastRemainingText = useRef('');
    const [isDragging, setIsDragging] = useState(false);

    const paint = useCallback((current: number) => {
        const total = maxRef.current;
        const ratio = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
        if (fillRef.current) {
            fillRef.current.style.transform = `scaleX(${ratio})`;
        }
        if (!showTimes) return;
        const nextElapsed = formatTime(current);
        if (elapsedRef.current && nextElapsed !== lastElapsedText.current) {
            lastElapsedText.current = nextElapsed;
            elapsedRef.current.textContent = nextElapsed;
        }
        const nextRemaining = `-${formatTime(Math.max(0, total - current))}`;
        if (remainingRef.current && nextRemaining !== lastRemainingText.current) {
            lastRemainingText.current = nextRemaining;
            remainingRef.current.textContent = nextRemaining;
        }
    }, [showTimes]);

    useMotionValueEvent(value, 'change', current => {
        if (dragRef.current !== null) return;
        const pending = pendingSeekRef.current;
        if (pending) {
            const now = performance.now();
            if (Math.abs(current - pending.target) <= 1.25 || now >= pending.until) {
                pendingSeekRef.current = null;
            } else {
                return;
            }
        }
        paint(current);
    });

    // 切歌或总时长变化时立刻刷新进度比例与总时长文本。
    useEffect(() => {
        pendingSeekRef.current = null;
        paint(dragRef.current ?? value.get());
    }, [max, paint, value]);

    const valueAt = (clientX: number): number => {
        const rect = trackRef.current?.getBoundingClientRect();
        const total = maxRef.current;
        if (!rect || rect.width <= 0 || total <= 0) return 0;
        return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * total;
    };

    const finishDrag = (commit: boolean) => {
        const committed = dragRef.current;
        dragRef.current = null;
        setIsDragging(false);
        onDragStateChange?.(false);
        if (commit && committed !== null) {
            pendingSeekRef.current = {
                target: committed,
                until: performance.now() + OPTIMISTIC_SEEK_HOLD_MS,
            };
            paint(committed);
            onCommit(committed);
        } else {
            pendingSeekRef.current = null;
            paint(value.get());
        }
    };

    const trackBg = lightSurface ? 'bg-black/14' : 'bg-white/18';
    const fillBg = lightSurface ? 'bg-black/68' : 'bg-white/74';

    return (
        <div className={`select-none ${className}`}>
            <div
                ref={trackRef}
                role="slider"
                tabIndex={disabled ? -1 : 0}
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={Math.round(max)}
                aria-valuenow={Math.round(dragRef.current ?? value.get())}
                aria-disabled={disabled || undefined}
                className="relative flex h-8 w-full touch-none items-center"
                onPointerDown={event => {
                    if (disabled || maxRef.current <= 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const next = valueAt(event.clientX);
                    dragRef.current = next;
                    pendingSeekRef.current = null;
                    lastScrubSentAtRef.current = 0;
                    setIsDragging(true);
                    onDragStateChange?.(true);
                    paint(next);
                }}
                onPointerMove={event => {
                    if (dragRef.current === null) return;
                    const next = valueAt(event.clientX);
                    dragRef.current = next;
                    paint(next);
                    if (onScrub) {
                        const now = performance.now();
                        if (now - lastScrubSentAtRef.current >= SCRUB_PREVIEW_INTERVAL_MS) {
                            lastScrubSentAtRef.current = now;
                            onScrub(next);
                        }
                    }
                }}
                onPointerUp={() => finishDrag(true)}
                onPointerCancel={() => finishDrag(false)}
                onKeyDown={event => {
                    if (disabled || maxRef.current <= 0) return;
                    const step = maxRef.current / 50;
                    if (event.key === 'ArrowRight') onCommit(Math.min(maxRef.current, value.get() + step));
                    if (event.key === 'ArrowLeft') onCommit(Math.max(0, value.get() - step));
                }}
            >
                <div
                    className={`relative h-[10px] w-full overflow-hidden rounded-[999px] ${trackBg}`}
                    style={{
                        transform: `scaleY(${isDragging ? 1 : 0.48})`,
                        transition: 'transform 160ms var(--ph-ease)',
                        willChange: 'transform',
                    }}
                >
                    <div
                        ref={fillRef}
                        className={`h-full w-full origin-left ${fillBg}`}
                        style={{ transform: 'scaleX(0)', willChange: 'transform' }}
                    />
                </div>
            </div>
            {showTimes && (
                <div className={`-mt-0.5 flex justify-between text-[11.5px] font-medium tabular-nums transition-opacity duration-150 ${isDragging ? 'opacity-95' : 'opacity-65'}`}>
                    <span ref={elapsedRef}>0:00</span>
                    <span ref={remainingRef}>-0:00</span>
                </div>
            )}
        </div>
    );
};

export default PhoneScrubber;
