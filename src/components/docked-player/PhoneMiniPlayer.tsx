import React from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { Disc3, Loader2, Pause, Play, SkipForward } from 'lucide-react';
import type { SongResult } from '../../types';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { useSafeAreaStore } from '../../services/androidSystemBars';
import { closeSettings, useSettingsModalStore } from '../../stores/useSettingsModalStore';
import { PHONE_DOCK, PHONE_DOCK_SPRING, usePhoneDockStore } from '../../stores/usePhoneDockStore';
import { formatSongName } from '../../utils/songNameFormatter';
import type { TrackNavigation } from '../FloatingPlayerControls';

// src/components/docked-player/PhoneMiniPlayer.tsx
// 手机上的迷你播放条：一颗半透明的光胶囊（和页签胶囊同一种玻璃），封面、歌名歌手、播放、下一首；点歌名那一块进播放页。
// 平时在页签胶囊上面占满一行；往下翻页面时（usePhoneDockStore.collapsed）缩到右下角，和缩成图标的页签胶囊并排，
// 只留封面、歌名和播放键。位置和大小用数值做弹簧，和页签胶囊同一个弹簧一起动。没有进度线（用的人嫌它压着胶囊的边）。

type PhoneMiniPlayerProps = {
    song: SongResult;
    cover: string | null;
    isPlaying: boolean;
    isLoading: boolean;
    canTogglePlay: boolean;
    controlsDisabled: boolean;
    trackNavigation?: TrackNavigation | null;
    onTogglePlay: () => void;
    onNavigateToPlayer: () => void;
};

const useViewportWidth = (): number => {
    const [width, setWidth] = React.useState(() => (typeof window === 'undefined' ? 390 : window.innerWidth));
    React.useEffect(() => {
        const onResize = () => setWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return width;
};

const PhoneMiniPlayer: React.FC<PhoneMiniPlayerProps> = ({
    song, cover, isPlaying, isLoading, canTogglePlay, controlsDisabled, trackNavigation, onTogglePlay, onNavigateToPlayer,
}) => {
    const { t } = useTranslation();
    const settingsOpen = useSettingsModalStore(state => state.settingsModalState.isOpen);
    const collapsed = usePhoneDockStore(state => state.collapsed);
    const safeBottom = useSafeAreaStore(state => state.bottom);
    const viewport = useViewportWidth();
    const full = viewport - PHONE_DOCK.margin * 2;
    const dockBottom = safeBottom + PHONE_DOCK.bottomGap;
    const shrink = PHONE_DOCK.collapsedTabWidth + PHONE_DOCK.gap;
    const height = collapsed ? PHONE_DOCK.collapsedHeight : PHONE_DOCK.miniHeight;
    // 收起后太窄（小屏）就连歌名也不放，只留封面和播放键。
    const showsTitle = !collapsed || full - shrink >= 150;

    // 设置整页开着时点它：先收起设置，再进播放页（不然设置会盖在播放页上面）。
    const open = () => {
        if (useSettingsModalStore.getState().settingsModalState.isOpen) closeSettings();
        onNavigateToPlayer();
    };

    return (
        <motion.section
            aria-label={t('libraryList.expandPlayer')}
            data-docked-player
            data-docked-player-phone
            data-collapsed={collapsed || undefined}
            className="phone-glass pointer-events-auto fixed flex items-center overflow-hidden"
            initial={false}
            animate={{
                left: PHONE_DOCK.margin + (collapsed ? shrink : 0),
                width: full - (collapsed ? shrink : 0),
                bottom: dockBottom + (collapsed ? 0 : PHONE_DOCK.tabHeight + PHONE_DOCK.gap),
                height,
            }}
            transition={PHONE_DOCK_SPRING}
            style={{
                color: 'var(--text-primary)',
                padding: 5,
                // 设置整页（z-100）开着时也浮在它上面，和页签胶囊一样。
                zIndex: settingsOpen ? 101 : 90,
            }}
        >
            <button
                type="button"
                onClick={open}
                aria-label={t('libraryList.expandPlayer')}
                data-docked-player-expand
                className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left [-webkit-tap-highlight-color:transparent]"
            >
                <span className="grid aspect-square h-full shrink-0 place-items-center overflow-hidden rounded-[999px] bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] shadow-[0_2px_8px_rgba(0,0,0,0.18)]">
                    {cover ? <img src={cover} alt="" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={18} className="opacity-40" />}
                </span>
                {showsTitle && (
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold leading-[18px]">{formatSongName(song)}</span>
                        <AnimatePresence initial={false}>
                            {!collapsed && (
                                <motion.span
                                    key="artist"
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 0.55, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.16 }}
                                    className="block truncate text-[12px] leading-4"
                                >
                                    {getSongArtistLabel(song)}
                                </motion.span>
                            )}
                        </AnimatePresence>
                    </span>
                )}
            </button>
            <button
                type="button"
                onClick={onTogglePlay}
                disabled={!canTogglePlay || controlsDisabled}
                aria-label={t(isPlaying ? 'ui.pause' : 'ui.play')}
                data-docked-player-toggle
                className="phone-pressable grid h-10 w-10 shrink-0 place-items-center rounded-full transition disabled:opacity-40"
            >
                {isLoading && !canTogglePlay
                    ? <Loader2 size={21} className="animate-spin" />
                    : isPlaying ? <Pause size={22} fill="currentColor" strokeWidth={0} /> : <Play size={22} fill="currentColor" strokeWidth={0} className="translate-x-px" />}
            </button>
            <AnimatePresence initial={false}>
                {!collapsed && (
                    <motion.button
                        key="next"
                        type="button"
                        initial={{ opacity: 0, width: 0 }}
                        animate={{ opacity: 1, width: 40 }}
                        exit={{ opacity: 0, width: 0 }}
                        transition={{ duration: 0.18 }}
                        className="phone-pressable grid h-10 shrink-0 place-items-center rounded-full disabled:opacity-30"
                        onClick={trackNavigation?.onNext}
                        disabled={!trackNavigation?.canNext}
                        aria-label={t('options.playerControlSlotAction_next')}
                    >
                        <SkipForward size={21} fill="currentColor" strokeWidth={2} />
                    </motion.button>
                )}
            </AnimatePresence>
        </motion.section>
    );
};

export default PhoneMiniPlayer;
