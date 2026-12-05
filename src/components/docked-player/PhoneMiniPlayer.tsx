import React from 'react';
import { useTranslation } from 'react-i18next';
import { Disc3, Loader2, Pause, Play, SkipForward } from 'lucide-react';
import type { SongResult } from '../../types';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import { useSafeAreaStore } from '../../services/androidSystemBars';
import { closeSettings, useSettingsModalStore } from '../../stores/useSettingsModalStore';
import { PHONE_DOCK, usePhoneDockStore } from '../../stores/usePhoneDockStore';
import { formatSongName } from '../../utils/songNameFormatter';
import type { TrackNavigation } from '../FloatingPlayerControls';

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

    const full = Math.max(240, viewport - PHONE_DOCK.margin * 2);
    const dockBottom = safeBottom + PHONE_DOCK.bottomGap;
    const shrink = PHONE_DOCK.collapsedTabWidth + PHONE_DOCK.gap;
    const liftY = -(PHONE_DOCK.tabHeight + PHONE_DOCK.gap);
    const showsTitle = !collapsed || full - shrink >= 146;

    const open = () => {
        if (useSettingsModalStore.getState().settingsModalState.isOpen) closeSettings();
        onNavigateToPlayer();
    };

    const clipInset = collapsed
        ? `inset(1px 0px 1px ${shrink}px round 999px)`
        : 'inset(0px 0px 0px 0px round 999px)';

    return (
        <section
            aria-label={t('libraryList.expandPlayer')}
            data-docked-player
            data-docked-player-phone
            data-collapsed={collapsed || undefined}
            className="phone-glass pointer-events-auto fixed overflow-hidden"
            style={{
                left: PHONE_DOCK.margin,
                width: full,
                bottom: dockBottom,
                height: PHONE_DOCK.miniHeight,
                color: 'var(--text-primary)',
                zIndex: settingsOpen ? 101 : 90,
                transform: `translate3d(0, ${collapsed ? 0 : liftY}px, 0)`,
                clipPath: clipInset,
                WebkitClipPath: clipInset,
                transition: 'transform 240ms var(--ph-ease), clip-path 240ms var(--ph-ease)',
                willChange: 'transform, clip-path',
            }}
        >
            <div
                className="flex h-full items-center"
                style={{
                    padding: 5,
                    paddingLeft: collapsed ? shrink + 5 : 5,
                    transition: 'padding-left 0s',
                }}
            >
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
        </section>
    );
};

export default PhoneMiniPlayer;
