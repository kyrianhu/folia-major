import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValueEvent, useTransform, type MotionValue } from 'framer-motion';

// src/components/phone-player/PhoneScrubber.tsx
// 手机播放页的进度条（学 Apple Music）：一条细的圆角槽，按住变粗，拖到哪松手就跳到哪；下面左边是已放的时间，
// 右边是还剩多少（前面带减号）。位置跟着 currentTime（MotionValue）走，时间文字直接改 DOM，不让整页每帧重渲染。
// 音量条也用它（showTimes 为 false 时不画时间）。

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
    disabled?: boolean;
    label: string;
    /** 画不画下面那一行时间。 */
    showTimes?: boolean;
    className?: string;
    /** 槽两头的图标（音量条的小喇叭、大喇叭）。 */
    leading?: React.ReactNode;
    trailing?: React.ReactNode;
};

export const PhoneScrubber: React.FC<ScrubberProps> = ({ value, max, onCommit, disabled = false, label, showTimes = true, className = '', leading, trailing }) => {
    const trackRef = useRef<HTMLDivElement>(null);
    const elapsedRef = useRef<HTMLSpanElement>(null);
    const remainingRef = useRef<HTMLSpanElement>(null);
    const [dragValue, setDragValue] = useState<number | null>(null);
    const dragRef = useRef<number | null>(null);
    const shown = useTransform(value, current => (dragRef.current ?? current));
    const width = useTransform(shown, current => `${max > 0 ? Math.min(100, Math.max(0, (current / max) * 100)) : 0}%`);

    const paintTimes = (current: number) => {
        if (elapsedRef.current) elapsedRef.current.textContent = formatTime(current);
        if (remainingRef.current) remainingRef.current.textContent = `-${formatTime(Math.max(0, max - current))}`;
    };
    useMotionValueEvent(shown, 'change', current => {
        if (showTimes) paintTimes(current);
    });
    useEffect(() => {
        if (showTimes) paintTimes(dragRef.current ?? value.get());
    });

    const valueAt = (clientX: number): number => {
        const rect = trackRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) return 0;
        return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * max;
    };
    const update = (next: number) => {
        dragRef.current = next;
        setDragValue(next);
        // 拖动时 currentTime 不动，手动刷一下宽度和时间。
        shown.set(next);
        if (showTimes) paintTimes(next);
    };

    return (
        <div className={`select-none ${className}`}>
            <div className="flex items-center gap-3">
                {leading}
                <div
                    ref={trackRef}
                    role="slider"
                    tabIndex={disabled ? -1 : 0}
                    aria-label={label}
                    aria-valuemin={0}
                    aria-valuemax={Math.round(max)}
                    aria-valuenow={Math.round(dragValue ?? value.get())}
                    aria-disabled={disabled || undefined}
                    className="relative flex h-7 min-w-0 flex-1 touch-none items-center"
                    onPointerDown={event => {
                        if (disabled || max <= 0) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        update(valueAt(event.clientX));
                    }}
                    onPointerMove={event => {
                        if (dragRef.current === null) return;
                        update(valueAt(event.clientX));
                    }}
                    onPointerUp={() => {
                        const committed = dragRef.current;
                        dragRef.current = null;
                        setDragValue(null);
                        if (committed !== null) onCommit(committed);
                    }}
                    onPointerCancel={() => {
                        dragRef.current = null;
                        setDragValue(null);
                    }}
                    onKeyDown={event => {
                        if (disabled) return;
                        const step = max / 50;
                        if (event.key === 'ArrowRight') onCommit(Math.min(max, value.get() + step));
                        if (event.key === 'ArrowLeft') onCommit(Math.max(0, value.get() - step));
                    }}
                >
                    <motion.div
                        className="relative w-full overflow-hidden rounded-[999px] bg-white/25"
                        animate={{ height: dragValue !== null ? 12 : 6 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                    >
                        <motion.div className="h-full rounded-[999px] bg-white/85" style={{ width, height: '100%' }} />
                    </motion.div>
                </div>
                {trailing}
            </div>
            {showTimes && (
                <div className={`mt-0.5 flex justify-between text-[11.5px] font-medium tabular-nums transition-opacity ${dragValue !== null ? 'opacity-90' : 'opacity-55'}`}>
                    <span ref={elapsedRef}>0:00</span>
                    <span ref={remainingRef}>-0:00</span>
                </div>
            )}
        </div>
    );
};

export default PhoneScrubber;
