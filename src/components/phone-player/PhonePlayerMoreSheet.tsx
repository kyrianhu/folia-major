import React from 'react';
import { useTranslation } from 'react-i18next';
import {
    AudioLines, Captions, Clock, Disc3, Image, ListPlus, Palette, Settings, Sparkles, SlidersHorizontal, Timer, Wand2,
} from 'lucide-react';
import type { SongResult } from '../../types';
import type { SlotContextFromApp } from '../FloatingPlayerControls';
import { useGraphicsPreset } from '../modal/settings/pages/graphics/useGraphicsPreset';
import { getSongAlbumLabel, getSongArtistLabel, getSongCoverUrl } from '../../services/onlineMusic/songMetadata';
import { openSettings } from '../../stores/useSettingsModalStore';
import { getSizedCoverUrl } from '../../utils/coverUrl';
import { GRAPHICS_PRESET_IDS } from '../../utils/graphicsQuality';
import { formatSongName } from '../../utils/songNameFormatter';

// src/components/phone-player/PhonePlayerMoreSheet.tsx
// Folia 视觉播放页的「调校」底部抽屉：集中收纳歌词样式、背景、画质档位、主题配色、字幕、
// 添加歌单、睡眠定时、音频效果器、歌词匹配与偏移、以及全部设置入口，复用宿主已有命令与弹窗。

type PhonePlayerMoreSheetProps = {
    song: SongResult;
    slotContext: SlotContextFromApp;
    onClose: () => void;
    onCollapsePlayer?: () => void;
};

type ActionTile = {
    id: string;
    label: string;
    icon: React.ReactNode;
    disabled?: boolean;
    onClick: () => void;
};

const PhonePlayerMoreSheet: React.FC<PhonePlayerMoreSheetProps> = ({ song, slotContext, onClose, onCollapsePlayer }) => {
    const { t } = useTranslation();
    const { preset, choose } = useGraphicsPreset();
    const cover = getSongCoverUrl(song);
    const album = getSongAlbumLabel(song);
    const artist = getSongArtistLabel(song);

    const runCommand = (commandId: string) => {
        onClose();
        slotContext.invokeCommandById(commandId);
    };

    const tiles: ActionTile[] = [
        {
            id: 'visualizer-picker',
            label: t('options.playerControlSlotAction_lyricStyle'),
            icon: <Palette size={19} />,
            disabled: !slotContext.canInvokeCommandById('visualizer-picker'),
            onClick: () => runCommand('visualizer-picker'),
        },
        {
            id: 'background-picker',
            label: t('commandPalette.commands.background-picker.title'),
            icon: <Image size={19} />,
            disabled: !slotContext.canInvokeCommandById('background-picker'),
            onClick: () => runCommand('background-picker'),
        },
        {
            id: 'theme-quick-editor',
            label: t('commandPalette.commands.theme-quick-editor.title'),
            icon: <Sparkles size={19} />,
            disabled: !slotContext.canInvokeCommandById('theme-quick-editor'),
            onClick: () => runCommand('theme-quick-editor'),
        },
        {
            id: 'settings-subtitles',
            label: t('options.playerControlSlotAction_subtitles'),
            icon: <Captions size={19} />,
            disabled: !slotContext.canInvokeCommandById('settings-subtitles'),
            onClick: () => runCommand('settings-subtitles'),
        },
        {
            id: 'playback-add-to-playlist',
            label: t('options.playerControlSlotAction_addToPlaylist'),
            icon: <ListPlus size={19} />,
            disabled: !slotContext.canInvokeCommandById('playback-add-to-playlist'),
            onClick: () => runCommand('playback-add-to-playlist'),
        },
        {
            id: 'sleep-timer',
            label: t('options.playerControlSlotAction_sleepTimer'),
            icon: <Timer size={19} />,
            disabled: !slotContext.canInvokeCommandById('sleep-timer'),
            onClick: () => runCommand('sleep-timer'),
        },
        {
            id: 'playback-equalizer',
            label: t('commandPalette.commands.playback-equalizer.title'),
            icon: <AudioLines size={19} />,
            disabled: !slotContext.canInvokeCommandById('playback-equalizer'),
            onClick: () => runCommand('playback-equalizer'),
        },
        {
            id: 'playback-auto-match-best-lyric',
            label: t('commandPalette.commands.playback-auto-match-best-lyric.title'),
            icon: <Wand2 size={19} />,
            disabled: !slotContext.canInvokeCommandById('playback-auto-match-best-lyric'),
            onClick: () => runCommand('playback-auto-match-best-lyric'),
        },
        {
            id: 'global-lyric-offset',
            label: t('globalLyricOffset.title'),
            icon: <Clock size={19} />,
            onClick: () => {
                onClose();
                openSettings('options', 'globalLyricOffset');
            },
        },
        {
            id: 'all-settings',
            label: t('libraryList.settings'),
            icon: <Settings size={19} />,
            onClick: () => {
                onClose();
                onCollapsePlayer?.();
                openSettings('options');
            },
        },
    ];

    return (
        <div className="phone-player-scroll flex h-full flex-col gap-5 overflow-y-auto overscroll-contain px-5 pb-6 pt-1">
            {/* 当前歌曲卡片 */}
            <div className="flex items-center gap-3.5 rounded-[18px] border border-[var(--ph-border)] p-3" style={{ backgroundColor: 'var(--ph-surface)', color: 'var(--ph-sheet-ink)' }}>
                <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[12px]" style={{ backgroundColor: 'var(--ph-surface-strong)' }}>
                    {cover
                        ? <img src={getSizedCoverUrl(cover, 140)} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" />
                        : <Disc3 size={24} className="opacity-45" />}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[16px] font-bold leading-5">{formatSongName(song)}</p>
                    <p className="mt-1 truncate text-[13px]" style={{ color: 'var(--ph-sheet-muted)' }}>
                        {[artist, album].filter(Boolean).join(' · ')}
                    </p>
                </div>
            </div>

            {/* 画质总档位快切 */}
            <section>
                <div className="mb-2.5 flex items-center justify-between px-0.5">
                    <span className="text-[13px] font-semibold" style={{ color: 'var(--ph-sheet-muted)' }}>{t('options.graphicsPreset')}</span>
                    <button
                        type="button"
                        onClick={() => {
                            onClose();
                            openSettings('options', 'graphics');
                        }}
                        className="ph-press flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium"
                        style={{ color: 'var(--text-accent)' }}
                    >
                        <SlidersHorizontal size={13} />
                        {t('options.graphicsPreset_custom')}
                    </button>
                </div>
                <div className="grid grid-cols-5 gap-1.5 rounded-[16px] border border-[var(--ph-border)] p-1.5" style={{ backgroundColor: 'var(--ph-surface)' }}>
                    {GRAPHICS_PRESET_IDS.map(id => {
                        const active = preset === id;
                        return (
                            <button
                                key={id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => choose(id)}
                                className="ph-press flex h-9 items-center justify-center rounded-[11px] text-[12.5px] font-semibold"
                                style={active
                                    ? { backgroundColor: 'var(--text-accent)', color: 'var(--text-on-accent, #fff)' }
                                    : { color: 'var(--ph-sheet-ink)', opacity: 0.78 }}
                            >
                                {t(`options.graphicsPreset_${id}`)}
                            </button>
                        );
                    })}
                </div>
            </section>

            {/* 快捷功能网格 */}
            <section className="grid grid-cols-2 gap-2.5">
                {tiles.map(tile => (
                    <button
                        key={tile.id}
                        type="button"
                        disabled={tile.disabled}
                        onClick={tile.onClick}
                        className="ph-press flex min-h-[52px] items-center gap-3 rounded-[16px] border border-[var(--ph-border)] px-3.5 py-2.5 text-left disabled:opacity-35"
                        style={{ backgroundColor: 'var(--ph-surface)', color: 'var(--ph-sheet-ink)' }}
                    >
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px]" style={{ backgroundColor: 'var(--ph-surface-strong)', color: 'var(--text-accent)' }}>
                            {tile.icon}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium leading-tight">{tile.label}</span>
                    </button>
                ))}
            </section>
        </div>
    );
};

export default PhonePlayerMoreSheet;
