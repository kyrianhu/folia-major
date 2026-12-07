import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight, CircleHelp, Search, X, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_ANDROID_WEBVIEW } from '../../../../utils/platform';
import type { SettingsNavGroup, SettingsSectionId } from './settingsNavModel';

// src/components/modal/settings/navigation/SettingsPhoneMenu.tsx
// 手机整页设置的一级分类目录：采用统一的 Folia Studio Mobile 设计语言（--ph-surface 卡片、
// 1px 轻描边、克制的色调图标容器、统一搜索栏与大标题节奏，与主页/资料库/播放页底抽屉完全一致）。

/** 手机整页设置是否在用：安卓 WebView 恒为 true（零 MutationObserver 开销）；桌面端按 data-list-phone 判定。 */
export const usePhoneSettingsPage = (): boolean => {
    const read = () => IS_ANDROID_WEBVIEW || (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-list-phone'));
    const [phone, setPhone] = useState(read);
    useEffect(() => {
        if (IS_ANDROID_WEBVIEW) return undefined;
        const observer = new MutationObserver(() => setPhone(read()));
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-list-phone'] });
        setPhone(read());
        return () => observer.disconnect();
    }, []);
    return phone;
};

type SettingsPhoneMenuProps = {
    groups: SettingsNavGroup[];
    onSelectSection: (sectionId: SettingsSectionId) => void;
    onSelectHelp: () => void;
    query: string;
    onQueryChange: (query: string) => void;
    onSubmitQuery: () => void;
    results: React.ReactNode;
    reducedMotion: boolean;
    /** 返回设置主页时恢复上次进入二级菜单前的滚动位置。 */
    initialScrollTop?: number;
    onScrollTopChange?: (scrollTop: number) => void;
};

const Row: React.FC<{ icon: LucideIcon; label: string; onClick: () => void; last: boolean }> = ({ icon: Icon, label, onClick, last }) => (
    <button
        type="button"
        onClick={onClick}
        className="ph-press flex w-full items-center gap-3.5 pl-4 text-left active:bg-[var(--st-fill)]"
    >
        <span
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px]"
            style={{
                background: 'color-mix(in srgb, var(--text-accent) 13%, transparent)',
                color: 'var(--text-accent)',
            }}
        >
            <Icon size={18} strokeWidth={2} />
        </span>
        <span className={`flex min-h-[54px] min-w-0 flex-1 items-center gap-2 pr-4 ${last ? '' : 'border-b border-[var(--ph-border)]'}`}>
            <span className="min-w-0 flex-1 truncate text-[15.5px] font-medium text-[color:var(--st-t1)]">{label}</span>
            <ChevronRight size={17} className="shrink-0 text-[color:var(--st-t3)]" />
        </span>
    </button>
);

export const SettingsPhoneMenu: React.FC<SettingsPhoneMenuProps> = ({
    groups, onSelectSection, onSelectHelp, query, onQueryChange, onSubmitQuery, results, reducedMotion,
    initialScrollTop = 0, onScrollTopChange,
}) => {
    const { t } = useTranslation();
    const isSearching = query.trim() !== '';
    const scrollRef = useRef<HTMLDivElement>(null);

    // 返回设置主页时在首帧绘制前恢复上次离开时的滚动位置（哪进的就从哪退出）。
    useLayoutEffect(() => {
        if (!isSearching && scrollRef.current && initialScrollTop > 0) {
            scrollRef.current.scrollTop = initialScrollTop;
        }
    }, [initialScrollTop, isSearching]);

    return (
        <motion.div
            key="phone-menu"
            data-settings-phone-menu
            className="absolute inset-0 z-30 flex flex-col bg-[var(--bg-color)]"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: '-12%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: '-12%' }}
            transition={reducedMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 320, damping: 33, mass: 0.9 }}
        >
            {/* 非滚动顶栏（与主页/资料库/搜索页一致）：彻底避免 Chromium sticky + backdrop-filter 叠层重影 */}
            <header className="shrink-0 px-4 pb-3 pt-[calc(var(--folia-safe-top,0px)+12px)]">
                <h1 className="px-1 pb-3 pt-1 text-[28px] font-bold leading-tight tracking-[-0.025em] text-[color:var(--st-t1)]">
                    {t('libraryList.settings')}
                </h1>
                <form
                    onSubmit={event => {
                        event.preventDefault();
                        onSubmitQuery();
                    }}
                >
                    <label className="ph-chrome relative flex h-11 items-center gap-2.5 px-4 text-[color:var(--st-t3)]">
                        <Search size={18} className="shrink-0" aria-hidden />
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
                            className="min-w-0 flex-1 bg-transparent text-[15px] text-[color:var(--st-t1)] outline-none placeholder:text-[color:var(--st-t3)] [&::-webkit-search-cancel-button]:hidden"
                        />
                        {query && (
                            <button type="button" onClick={() => onQueryChange('')} aria-label={t('options.settingsSearchClear')} className="ph-press grid h-7 w-7 place-items-center rounded-full">
                                <X size={16} />
                            </button>
                        )}
                    </label>
                </form>
            </header>
            <div
                ref={scrollRef}
                data-settings-phone-scroll
                className="phone-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1"
                onScroll={event => {
                    if (!isSearching) onScrollTopChange?.(event.currentTarget.scrollTop);
                }}
            >
                {isSearching ? (
                    <div className="pb-4">{results}</div>
                ) : (
                    <nav aria-label={t('options.settingsNavMenu')} className="flex flex-col gap-5 pb-4">
                        {groups.map(group => (
                            <section key={group.id}>
                                <h2 className="px-3.5 pb-1.5 text-[12.5px] font-semibold tracking-wide text-[color:var(--st-t3)]">{group.label}</h2>
                                <div className="st-card overflow-hidden rounded-[22px] border border-[var(--ph-border)] bg-[var(--st-card)]">
                                    {group.items.map((item, index) => (
                                        <Row
                                            key={item.id}
                                            icon={item.icon}
                                            label={item.label}
                                            onClick={() => onSelectSection(item.id)}
                                            last={index === group.items.length - 1}
                                        />
                                    ))}
                                </div>
                            </section>
                        ))}
                        <div className="st-card overflow-hidden rounded-[22px] border border-[var(--ph-border)] bg-[var(--st-card)]">
                            <Row icon={CircleHelp} label={t('help.title')} onClick={onSelectHelp} last />
                        </div>
                    </nav>
                )}
            </div>
        </motion.div>
    );
};

export default SettingsPhoneMenu;
