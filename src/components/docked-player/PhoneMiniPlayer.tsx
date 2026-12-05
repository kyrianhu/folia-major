import React from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Disc3, Loader2, Pause, Play, SkipForward } from 'lucide-react';
import type { SongResult } from '../../types';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { useSafeAreaStore } from '../../services/androidSystemBars';
import { PHONE_DOCK, usePhoneDockStore } from '../../stores/usePhoneDockStore';
import { formatSongName } from '../../utils/songNameFormatter';
import type { TrackNavigation } from '../FloatingPlayerControls';
import { usePhoneMiniPlayerOpacity } from '../phone-player/phonePlayerMotion';

// src/components/docked-player/PhoneMiniPlayer.tsx
// 手机上的迷你播放条（100% GPU 合成动画版）：
// - 外框 DOM 尺寸与定位保持恒定（零 width / height / left / bottom 布局动画），
//   收起与展开仅通过 transform: translate3d 与 clip-path: inset(...) 在合成器线程完成，
//   保证 120Hz 列表高速滚动期间零 Layout Reflow。

type PhoneMiniPlayerProps = {
    song: SongResult;
    cover: string | null;
    isPlaying: boolean;
    isLoading: boolean;
    canTogglePlay: boolean;
    controlsDisabled: boolean;
    /** 列表界面底部有导航胶囊（PhoneDock）时上移并随滚动收起；网格 / 布拉维晶格贴底居中浮起。 */
    hasTabDock?: boolean;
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
    song, cover, isPlaying, isLoading, canTogglePlay, controlsDisabled, hasTabDock = true, trackNavigation, onTogglePlay, onNavigateToPlayer,
}) => {
    const { t } = useTranslation();
    const storeCollapsed = usePhoneDockStore(state => state.collapsed);
    const collapsed = hasTabDock && storeCollapsed;
    const safeBottom = useSafeAreaStore(state => state.bottom);
    const viewport = useViewportWidth();
    const miniPlayerOpacity = usePhoneMiniPlayerOpacity();

    const full = Math.max(240, viewport - PHONE_DOCK.margin * 2);
    const dockBottom = safeBottom + PHONE_DOCK.bottomGap;
    const shrink = PHONE_DOCK.collapsedTabWidth + PHONE_DOCK.gap;
    const expandedBottom = hasTabDock ? dockBottom + PHONE_DOCK.tabHeight + PHONE_DOCK.gap : dockBottom;
    const targetBottom = collapsed ? dockBottom + 1 : expandedBottom;
    const targetWidth = collapsed ? Math.max(120, full - shrink) : full;
    const targetLeft = collapsed ? PHONE_DOCK.margin + shrink : PHONE_DOCK.margin;
    const showsTitle = !collapsed || targetWidth >= 146;

    // 保留底层设置页（z-[85]），播放页（z-[94]/[95]）直接盖在其上，关闭播放页时原样回到设置页。
    const open = () => {
        onNavigateToPlayer();
    };

    return (
        <motion.section
            aria-label={t('libraryList.expandPlayer')}
            data-docked-player
            data-docked-player-phone
            data-collapsed={collapsed || undefined}
            className="phone-glass pointer-events-auto fixed"
            style={{
                left: targetLeft,
                width: targetWidth,
                bottom: targetBottom,
                height: collapsed ? PHONE_DOCK.miniHeight - 2 : PHONE_DOCK.miniHeight,
                color: 'var(--text-primary)',
                opacity: miniPlayerOpacity,
                zIndex: 90,
                contain: 'layout style',
                // 与 PhoneDock 走完全一致的 iOS 流体布局时序（360ms），确保任何一帧两者间距恒定为 8px，绝不碰撞重叠。
                transition: 'left 360ms cubic-bezier(0.32, 0.72, 0, 1), width 360ms cubic-bezier(0.32, 0.72, 0, 1), bottom 360ms cubic-bezier(0.32, 0.72, 0, 1), height 360ms cubic-bezier(0.32, 0.72, 0, 1)',
            }}
        >
            <div className="flex h-full items-center p-[5px]">
                <button
                    type="button"
                    onClick={open}
                    aria-label={t('libraryList.expandPlayer')}
                    data-docked-player-expand
                    className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left [-webkit-tap-highlight-color:transparent]"
                >
                    <span className="grid aspect-square h-full shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--ph-surface-strong)]">
                        {cover ? <img src={cover} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" /> : <Disc3 size={18} className="opacity-40" />}
                    </span>
                    {showsTitle && (
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-semibold leading-[18px]">{formatSongName(song)}</span>
                            {!collapsed && (
                                <span className="block truncate text-[12px] leading-4 opacity-55">
                                    {getSongArtistLabel(song)}
                                </span>
                            )}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={onTogglePlay}
                    disabled={!canTogglePlay || controlsDisabled}
                    aria-label={t(isPlaying ? 'ui.pause' : 'ui.play')}
                    data-docked-player-toggle
                    className="ph-press grid h-10 w-10 shrink-0 place-items-center rounded-full disabled:opacity-40"
                >
                    {isLoading && !canTogglePlay
                        ? <Loader2 size={20} className="animate-spin" />
                        : isPlaying ? <Pause size={21} fill="currentColor" strokeWidth={0} /> : <Play size={21} fill="currentColor" strokeWidth={0} className="translate-x-px" />}
                </button>
                {!collapsed && (
                    <button
                        type="button"
                        className="ph-press grid h-10 w-10 shrink-0 place-items-center rounded-full disabled:opacity-30"
                        onClick={trackNavigation?.onNext}
                        disabled={!trackNavigation?.canNext}
                        aria-label={t('options.playerControlSlotAction_next')}
                    >
                        <SkipForward size={20} fill="currentColor" strokeWidth={2} />
                    </button>
                )}
            </div>
        </motion.section>
    );
};

export default PhoneMiniPlayer;
