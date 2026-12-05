import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMotionValueEvent, type MotionValue } from 'framer-motion';
import type { Line, LyricData } from '../../types';

// src/components/phone-player/PhoneLyrics.tsx
// 视觉播放页底抽屉里的全篇歌词列表：左对齐、正在唱的那行高亮并支持逐字点亮，点任意行即跳转。
// 性能优化：
// - 用 O(1) 增量游标 + 二分查找定位当前行，替代每帧 O(N) 扫描；
// - 逐字更新仅在单字百分比变化时写 DOM，跳过已 100% 和未开始 0% 的字；
// - 长歌词行启用 content-visibility: auto 降低离屏绘制成本。

const USER_SCROLL_HOLD_MS = 3000;
const ACTIVE_ANCHOR = 0.3;

const binarySearchLine = (lines: readonly Line[], time: number): number => {
    let low = 0;
    let high = lines.length - 1;
    let found = -1;
    while (low <= high) {
        const mid = (low + high) >>> 1;
        if (lines[mid].startTime <= time) {
            found = mid;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return found;
};

const findActiveLineIndex = (lines: readonly Line[], time: number, hint: number): number => {
    const count = lines.length;
    if (count === 0) return -1;
    if (hint >= 0 && hint < count) {
        const currentStart = lines[hint].startTime;
        const nextStart = hint + 1 < count ? lines[hint + 1].startTime : Infinity;
        if (time >= currentStart && time < nextStart) return hint;
        if (time >= nextStart && hint + 1 < count) {
            const afterNext = hint + 2 < count ? lines[hint + 2].startTime : Infinity;
            if (time < afterNext) return hint + 1;
        }
    }
    return binarySearchLine(lines, time);
};

type PhoneLyricsProps = {
    lyrics: LyricData | null;
    time: MotionValue<number>;
    onSeekLine: (lyricSeconds: number) => void;
    isLoading?: boolean;
};

const PhoneLyrics: React.FC<PhoneLyricsProps> = ({ lyrics, time, onSeekLine, isLoading = false }) => {
    const { t } = useTranslation();
    const lines = useMemo(() => lyrics?.lines ?? [], [lyrics]);
    const wordByWord = Boolean(lyrics?.isWordByWord);
    const [active, setActive] = useState(() => binarySearchLine(lines, time.get()));
    const activeRef = useRef(active);
    activeRef.current = active;
    const scrollRef = useRef<HTMLDivElement>(null);
    const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
    const wordPercents = useRef<number[]>([]);
    const userScrollAt = useRef(0);
    const firstScroll = useRef(true);

    const paintWords = useCallback((current: number, index: number, force = false) => {
        if (!wordByWord || index < 0) return;
        const words = lines[index]?.words ?? [];
        for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
            const span = wordRefs.current[wordIndex];
            if (!span) continue;
            const word = words[wordIndex];
            const spanDuration = Math.max(0.001, word.endTime - word.startTime);
            const progress = Math.min(1, Math.max(0, (current - word.startTime) / spanDuration));
            const pct = Math.round(progress * 100);
            if (!force && wordPercents.current[wordIndex] === pct) continue;
            wordPercents.current[wordIndex] = pct;
            span.style.setProperty('--p', `${pct}%`);
        }
    }, [lines, wordByWord]);

    useMotionValueEvent(time, 'change', current => {
        const next = findActiveLineIndex(lines, current, activeRef.current);
        if (next !== activeRef.current) {
            activeRef.current = next;
            setActive(next);
        } else {
            paintWords(current, next);
        }
    });

    useEffect(() => {
        lineRefs.current.length = lines.length;
        const initial = binarySearchLine(lines, time.get());
        activeRef.current = initial;
        setActive(initial);
        firstScroll.current = true;
    }, [lines, time]);

    useEffect(() => {
        wordRefs.current.length = lines[active]?.words?.length ?? 0;
        wordPercents.current.length = 0;
        paintWords(time.get(), active, true);
        const container = scrollRef.current;
        const line = lineRefs.current[Math.max(0, active)];
        if (!container || !line) return;
        if (Date.now() - userScrollAt.current < USER_SCROLL_HOLD_MS) return;
        const top = line.offsetTop - container.clientHeight * ACTIVE_ANCHOR;
        container.scrollTo({ top: Math.max(0, top), behavior: firstScroll.current ? 'auto' : 'smooth' });
        firstScroll.current = false;
    }, [active, lines, paintWords, time]);

    if (lines.length === 0) {
        return (
            <div className="grid h-full place-items-center px-8 text-center text-[15px] font-medium opacity-55">
                {isLoading ? t('phonePlayer.lyricsLoading') : t('phonePlayer.noLyrics')}
            </div>
        );
    }

    return (
        <div
            ref={scrollRef}
            data-phone-lyrics
            className="phone-lyrics h-full overflow-y-auto overscroll-contain px-6"
            onTouchStart={() => { userScrollAt.current = Date.now(); }}
            onTouchMove={() => { userScrollAt.current = Date.now(); }}
            onWheel={() => { userScrollAt.current = Date.now(); }}
        >
            <div style={{ height: '22%' }} aria-hidden />
            {lines.map((line, index) => {
                const isActive = index === active;
                const text = line.fullText.trim();
                const isWordLine = isActive && wordByWord && line.words.length > 1;
                return (
                    <button
                        key={line.id ?? `${index}-${line.startTime}`}
                        ref={element => { lineRefs.current[index] = element; }}
                        type="button"
                        onClick={() => onSeekLine(line.startTime)}
                        data-active={isActive || undefined}
                        className="phone-lyric-line block w-full origin-left py-2.5 text-left"
                    >
                        {text === '' ? (
                            <span className="block text-[20px] font-bold leading-tight tracking-[0.3em]">• • •</span>
                        ) : isWordLine ? (
                            <span className="block text-[23px] font-bold leading-[1.28]">
                                {line.words.map((word, wordIndex) => (
                                    <span
                                        key={wordIndex}
                                        ref={element => { wordRefs.current[wordIndex] = element; }}
                                        className="phone-lyric-word"
                                    >
                                        {word.text}
                                    </span>
                                ))}
                            </span>
                        ) : (
                            <span className="block text-[23px] font-bold leading-[1.28]">{text}</span>
                        )}
                        {line.translation && (
                            <span className="mt-1 block text-[14.5px] font-medium leading-snug opacity-65">{line.translation}</span>
                        )}
                    </button>
                );
            })}
            <div style={{ height: '55%' }} aria-hidden />
        </div>
    );
};

export default PhoneLyrics;
