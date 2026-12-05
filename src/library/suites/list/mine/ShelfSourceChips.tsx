import React from 'react';
import { useTranslation } from 'react-i18next';
import { HardDrive, Heart, Server } from 'lucide-react';
import { platformMarkOf } from '../../../../components/login/PlatformMark';
import { ALL_LIKED, type ShelfSource } from './shelfModel';

// src/library/suites/list/mine/ShelfSourceChips.tsx
// 「我的喜欢」面板上切换平台的那一排：一颗颗写着名字的小胶囊，选中的是白底、平台色的字，没选的是半透明白。
// 原来是一排深色方块里画平台的单字记号，在彩色面板上糊成一片、认不出谁是谁（用的人说太丑了），这里重画。
// 名字前面一个小圆点是平台自己的颜色；全部是一颗心，本地、音乐服务器各有图标。放不下时横着滚。

type ShelfSourceChipsProps = {
    sources: readonly ShelfSource[];
    selected: string;
    onSelect: (source: string, pressed: HTMLElement) => void;
    /** 选中那颗胶囊的字色（面板的主色），白底上要看得清。 */
    accent: string;
    className?: string;
};

const glyphOf = (source: ShelfSource, isSelected: boolean, accent: string): React.ReactNode => {
    if (source.id === ALL_LIKED) return <Heart size={13} fill="currentColor" aria-hidden />;
    if (source.id === 'local') return <HardDrive size={13} aria-hidden />;
    if (source.id === 'navidrome') return <Server size={13} aria-hidden />;
    const color = platformMarkOf(source.id, source.label).color;
    return (
        <span
            aria-hidden
            className="block h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: color, boxShadow: isSelected ? `0 0 0 2px color-mix(in srgb, ${accent} 18%, transparent)` : '0 0 0 1.5px rgba(255,255,255,0.75)' }}
        />
    );
};

const ShelfSourceChips: React.FC<ShelfSourceChipsProps> = ({ sources, selected, onSelect, accent, className = '' }) => {
    const { t } = useTranslation();
    const all: ShelfSource = { id: ALL_LIKED, label: t('libraryList.allSources'), count: 1, signedOut: false, isLoading: false };
    return (
        <div role="tablist" aria-label={t('libraryList.liked')} className={`list-shelf-scroll flex items-center gap-1.5 overflow-x-auto ${className}`}>
            {[all, ...sources].map(source => {
                const isSelected = source.id === selected;
                const dim = source.signedOut || source.count === 0;
                const label = source.signedOut ? `${source.label} · ${t('libraryList.statusSignedOut')}` : source.label;
                return (
                    <button
                        key={source.id || 'all'}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        aria-label={label}
                        title={label}
                        data-list-shelf-source={source.id || 'all'}
                        onClick={event => onSelect(source.id, event.currentTarget)}
                        className={`phone-pressable flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12.5px] font-semibold transition-colors ${
                            isSelected
                                ? 'bg-white shadow-[0_4px_14px_rgba(0,0,0,0.18)]'
                                : `bg-white/[0.14] text-white hover:bg-white/25 ${dim ? 'opacity-50' : ''}`
                        }`}
                        style={isSelected ? { color: `color-mix(in srgb, ${accent} 78%, #1a0a10)` } : undefined}
                    >
                        {glyphOf(source, isSelected, accent)}
                        <span>{source.label}</span>
                    </button>
                );
            })}
        </div>
    );
};

export default ShelfSourceChips;
