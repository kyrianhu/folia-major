import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMotionValueEvent, type MotionValue } from 'framer-motion';
import type { Line, LyricData } from '../../types';

// src/components/phone-player/PhoneLyrics.tsx
// 手机播放页的歌词（学 Apple Music）：大号粗体、左对齐，一行一行往上滚，正在唱的那行亮、其他行暗；
// 逐字歌词的那一行按字从左往右亮起来。点一行跳到那一行。手指翻过歌词以后几秒内不自动跟，松开一会儿再接着跟。
// 时间来自歌词时钟（lyricCurrentTime，带着这首歌的偏移），只在换行时改 React 状态；逐字的亮度直接改 DOM。

/** 手指翻过以后，这么久不自动滚回正在唱的那一行。 */
const USER_SCROLL_HOLD_MS = 3000;
/** 正在唱的那行停在容器高度的这个位置。 */
const ACTIVE_ANCHOR = 0.3;

const activeIndexAt = (lines: readonly Line[], time: number): number => {
    let found = -1;
    for (let index = 0; index < lines.length; index += 1) {
        if (lines[index].startTime <= time) found = index;
        else break;
    }
    return found;
};

type PhoneLyricsProps = {
    lyrics: LyricData | null;
    time: MotionValue<number>;
    /** 点一行：跳到这一行（歌词时钟上的秒数）。 */
    onSeekLine: (lyricSeconds: number) => void;
    isLoading?: boolean;
};

const PhoneLyrics: React.FC<PhoneLyricsProps> = ({ lyrics, time, onSeekLine, isLoading = false }) => {
    const { t } = useTranslation();
    const lines = useMemo(() => lyrics?.lines ?? [], [lyrics]);
    const wordByWord = Boolean(lyrics?.isWordByWord);
    const [active, setActive] = useState(() => activeIndexAt(lines, time.get()));
    const scrollRef = useRef<HTMLDivElement>(null);
    const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
    const userScrollAt = useRef(0);
    const firstScroll = useRef(true);

    const paintWords = (current: number, index: number) => {
        if (!wordByWord || index < 0) return;
        const words = lines[index]?.words ?? [];
        words.forEach((word, wordIndex) => {
            const span = wordRefs.current[wordIndex];
            if (!span) return;
            const span_ = Math.max(0.001, word.endTime - word.startTime);
            const progress = Math.min(1, Math.max(0, (current - word.startTime) / span_));
            span.style.setProperty('--p', `${Math.round(progress * 100)}%`);
        });
    };

    useMotionValueEvent(time, 'change', current => {
        const next = activeIndexAt(lines, current);
        if (next !== active) setActive(next);
        else paintWords(current, next);
    });

    useEffect(() => {
        setActive(activeIndexAt(lines, time.get()));
        firstScroll.current = true;
    }, [lines, time]);

    // 换行以后：逐字的那行先画一遍，再把它滚到上面三成的位置（手指刚翻过就先不滚）。
    useEffect(() => {
        paintWords(time.get(), active);
        const container = scrollRef.current;
        const line = lineRefs.current[Math.max(0, active)];
        if (!container || !line) return;
        if (Date.now() - userScrollAt.current < USER_SCROLL_HOLD_MS) return;
        const top = line.offsetTop - container.clientHeight * ACTIVE_ANCHOR;
        container.scrollTo({ top: Math.max(0, top), behavior: firstScroll.current ? 'auto' : 'smooth' });
        firstScroll.current = false;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, lines]);

    if (lines.length === 0) {
        return (
            <div className="grid h-full place-items-center px-8 text-center text-[17px] font-semibold opacity-55">
                {isLoading ? t('phonePlayer.lyricsLoading') : t('phonePlayer.noLyrics')}
            </div>
        );
    }

    return (
        <div
            ref={scrollRef}
            data-phone-lyrics
            className="phone-lyrics h-full overflow-y-auto overscroll-contain px-7"
            onTouchStart={() => { userScrollAt.current = Date.now(); }}
            onTouchMove={() => { userScrollAt.current = Date.now(); }}
            onWheel={() => { userScrollAt.current = Date.now(); }}
        >
            <div style={{ height: '26%' }} aria-hidden />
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
                            <span className="block text-[22px] font-bold leading-tight tracking-[0.3em]">• • •</span>
                        ) : isWordLine ? (
                            <span className="block text-[27px] font-bold leading-[1.22]">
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
                            <span className="block text-[27px] font-bold leading-[1.22]">{text}</span>
                        )}
                        {line.translation && (
                            <span className="mt-1 block text-[16px] font-semibold leading-snug opacity-70">{line.translation}</span>
                        )}
                    </button>
                );
            })}
            <div style={{ height: '60%' }} aria-hidden />
        </div>
    );
};

export default PhoneLyrics;
