import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight, CircleHelp, Search, X, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SettingsNavGroup, SettingsSectionId } from './settingsNavModel';

// src/components/modal/settings/navigation/SettingsPhoneMenu.tsx
// 手机整页的设置（列表界面的手机排法，<html data-list-phone>）的第一层：学 ColorOS 的设置——大标题，
// 顶上一颗半透明透光的搜索胶囊（和底部的迷你播放条同一种玻璃），下面按组排成圆角卡片，一行一个分类：
// 彩色的小图标、名字、右箭头。点一行滑进那一页（页眉左边有返回键）；搜索时卡片换成命中的设置项。
// 没有菜单键和关闭键：分类就在这一页上，出口是底部的页签胶囊和系统返回。

/** 手机整页的设置是否在用：列表界面的手机排法挂着时根元素有 data-list-phone。 */
export const usePhoneSettingsPage = (): boolean => {
    const read = () => typeof document !== 'undefined' && document.documentElement.hasAttribute('data-list-phone');
    const [phone, setPhone] = useState(read);
    useEffect(() => {
        const observer = new MutationObserver(() => setPhone(read()));
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-list-phone'] });
        setPhone(read());
        return () => observer.disconnect();
    }, []);
    return phone;
};

/** 分类图标的底色：按出现的顺序轮着用，像系统设置那样一行一种颜色。 */
const TILE_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899', '#64748b', '#f97316', '#14b8a6', '#6366f1', '#84cc16'];

type SettingsPhoneMenuProps = {
    groups: SettingsNavGroup[];
    onSelectSection: (sectionId: SettingsSectionId) => void;
    onSelectHelp: () => void;
    query: string;
    onQueryChange: (query: string) => void;
    onSubmitQuery: () => void;
    /** 搜索时画在搜索框下面的命中列表（SettingsSearchResults）。 */
    results: React.ReactNode;
    reducedMotion: boolean;
};

const Row: React.FC<{ icon: LucideIcon; label: string; color: string; onClick: () => void; last: boolean }> = ({ icon: Icon, label, color, onClick, last }) => (
    <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3.5 pl-4 text-left transition-colors active:bg-[var(--st-fill)]"
    >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] text-white" style={{ backgroundColor: color }}>
            <Icon size={18} />
        </span>
        <span className={`flex min-h-[56px] min-w-0 flex-1 items-center gap-2 pr-3 ${last ? '' : 'border-b border-[var(--st-line)]'}`}>
            <span className="min-w-0 flex-1 truncate text-[16px] text-[color:var(--st-t1)]">{label}</span>
            <ChevronRight size={18} className="shrink-0 text-[color:var(--st-t3)]" />
        </span>
    </button>
);

export const SettingsPhoneMenu: React.FC<SettingsPhoneMenuProps> = ({
    groups, onSelectSection, onSelectHelp, query, onQueryChange, onSubmitQuery, results, reducedMotion,
}) => {
    const { t } = useTranslation();
    const isSearching = query.trim() !== '';
    let colorIndex = 0;

    return (
        <motion.div
            key="phone-menu"
            data-settings-phone-menu
            className="absolute inset-0 z-30 flex flex-col bg-[var(--bg-color)]"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: '-18%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: '-18%' }}
            transition={{ duration: reducedMotion ? 0.12 : 0.32, ease: [0.05, 0.7, 0.1, 1] }}
        >
            <div data-settings-phone-scroll className="phone-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-[calc(var(--folia-safe-top,0px)+10px)]">
                <h1 className="px-1 pb-3 pt-2 text-[32px] font-bold leading-tight tracking-tight text-[color:var(--st-t1)]">{t('libraryList.settings')}</h1>
                <form
                    className="sticky top-0 z-10 -mx-1 px-1 pb-3"
                    onSubmit={event => {
                        event.preventDefault();
                        onSubmitQuery();
                    }}
                >
                    <label className="phone-glass relative flex h-12 items-center gap-2.5 px-4 text-[color:var(--st-t3)]">
                        <Search size={19} className="shrink-0" aria-hidden />
                        <input
                            type="search"
                            value={query}
                            onChange={event => onQueryChange(event.target.value)}
                            onKeyDown={event => {
                                if (event.key === 'Escape' && query) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    onQueryChange('');
                                }
                            }}
                            enterKeyHint="search"
                            placeholder={t('options.settingsSearchPlaceholder')}
                            aria-label={t('options.settingsSearchPlaceholder')}
                            className="min-w-0 flex-1 bg-transparent text-[16px] text-[color:var(--st-t1)] outline-none placeholder:text-[color:var(--st-t3)] [&::-webkit-search-cancel-button]:hidden"
                        />
                        {query && (
                            <button type="button" onClick={() => onQueryChange('')} aria-label={t('options.settingsSearchClear')} className="grid h-7 w-7 place-items-center rounded-full">
                                <X size={16} />
                            </button>
                        )}
                    </label>
                </form>
                {isSearching ? (
                    <div className="pb-4">{results}</div>
                ) : (
                    <nav aria-label={t('options.settingsNavMenu')} className="flex flex-col gap-5 pb-4">
                        {groups.map(group => (
                            <section key={group.id}>
                                <h2 className="px-4 pb-1.5 text-[13px] text-[color:var(--st-t3)]">{group.label}</h2>
                                <div className="overflow-hidden rounded-[22px] bg-[var(--st-card,var(--st-fill))]">
                                    {group.items.map((item, index) => (
                                        <Row
                                            key={item.id}
                                            icon={item.icon}
                                            label={item.label}
                                            color={TILE_COLORS[colorIndex++ % TILE_COLORS.length]}
                                            onClick={() => onSelectSection(item.id)}
                                            last={index === group.items.length - 1}
                                        />
                                    ))}
                                </div>
                            </section>
                        ))}
                        <div className="overflow-hidden rounded-[22px] bg-[var(--st-card,var(--st-fill))]">
                            <Row icon={CircleHelp} label={t('help.title')} color="#71717a" onClick={onSelectHelp} last />
                        </div>
                    </nav>
                )}
            </div>
        </motion.div>
    );
};

export default SettingsPhoneMenu;
