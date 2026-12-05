import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock3, HardDrive, Search, Server, X } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { useLibraryAccountProviders } from '../../../core/account/useLibraryAccount';
import { openLoginWindow } from '../../../../components/login/loginWindowStore';
import { platformMarkOf } from '../../../../components/login/PlatformMark';
import { orderRows, rowStatus } from '../../../../components/login/platformRows';
import { providerDisplayName } from '../../../../i18n/providerName';
import { openSettings } from '../../../../stores/useSettingsModalStore';
import { useSearchNavigationStore } from '../../../../stores/useSearchNavigationStore';
import { LIST_TITLEBAR_GUTTER } from '../ListPageHeader';
import { LIST_CONTENT_STYLE } from '../listLayout';
import { submitListSearch } from '../ListSidebar';
import { leaveToHome, useListShellStore } from '../listShellStore';

// src/library/suites/list/phone/PhoneSearch.tsx
// 手机的「搜索」页签，学 Apple Music 的搜索页：大标题、圆角的搜索框（一次搜所有来源），下面是最近搜过的词，
// 再下面是「浏览」——一格一格带颜色的方块，每个登录着的平台一格（点进去是它的探索页：排行榜、推荐，没有探索的平台是歌单），
// 本地和音乐服务器也各一格。提交以后结果是宿主的搜索页，盖在这一页上面；退回来还是这一页。

type Tile = { id: string; label: string; hint?: string; color: string; icon?: React.ReactNode; onClick: (pressed: HTMLElement) => void };

const tileBackground = (color: string): string => (
    `radial-gradient(120% 120% at 100% 0%, color-mix(in srgb, ${color} 70%, #fff) 0%, transparent 55%),`
    + `linear-gradient(150deg, color-mix(in srgb, ${color} 88%, #000) 0%, color-mix(in srgb, ${color} 62%, #000) 100%)`
);

const PhoneSearch: React.FC<LibraryHomeSurfaceProps> = (home) => {
    const { t } = useTranslation();
    const submitted = useSearchNavigationStore(state => state.searchQuery);
    const history = useSearchNavigationStore(state => state.searchHistory);
    const clearHistory = useSearchNavigationStore(state => state.clearSearchHistory);
    const [value, setValue] = useState(submitted);
    useEffect(() => setValue(submitted), [submitted]);
    const { providers } = useLibraryAccountProviders(home.account);

    const search = (query: string) => {
        (document.activeElement as HTMLElement | null)?.blur();
        void submitListSearch(home, query, (key, fallback) => t(key, fallback ?? ''));
    };
    const browse = (tab: 'local' | 'navidrome') => {
        home.onNativeTabSelected?.();
        useSearchNavigationStore.getState().setHomeViewTab(tab);
        useListShellStore.getState().setView('browse');
        leaveToHome();
    };

    const tiles: Tile[] = orderRows(providers, null).map(provider => {
        const label = providerDisplayName(t, provider, provider.providerId);
        const status = rowStatus(provider);
        const signedOut = status === 'signed-out' || status === 'ran-out';
        return {
            id: provider.providerId,
            label,
            hint: signedOut ? t('libraryList.statusSignedOut') : t('libraryList.browseExplore'),
            color: platformMarkOf(provider.providerId, label).color,
            onClick: async (pressed: HTMLElement) => {
                if (signedOut) {
                    openLoginWindow(provider.providerId, pressed);
                    return;
                }
                const result = await home.account.selectProvider(provider.providerId);
                if (result.action === 'login') {
                    openLoginWindow(provider.providerId, pressed);
                    return;
                }
                if (result.action === 'unavailable') return;
                home.onNativeTabSelected?.();
                // 有探索页的平台进探索（排行榜、推荐）；没有的，宿主自己退回歌单。
                useSearchNavigationStore.getState().setHomeViewTab('explore');
                useListShellStore.getState().setView('browse');
                leaveToHome();
            },
        };
    });
    tiles.push({ id: 'local', label: t('libraryList.local'), color: '#5b6b7f', icon: <HardDrive size={20} />, onClick: () => browse('local') });
    tiles.push({
        id: 'navidrome',
        label: t('libraryList.server'),
        hint: home.navidromeEnabled ? undefined : t('libraryList.notConnected'),
        color: '#6b5b8f',
        icon: <Server size={20} />,
        onClick: () => (home.navidromeEnabled ? browse('navidrome') : openSettings('options', 'integration')),
    });

    return (
        <div
            data-library-home="list"
            data-list-phone-search
            data-ponder-page-scope="none"
            inert={!home.isInteractive || undefined}
            className={`fixed right-0 top-0 flex flex-col overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            <div className="phone-scroll min-h-0 flex-1 overflow-y-auto">
                <h1 className="truncate px-5 pb-3 text-[28px] font-bold leading-tight tracking-[-0.025em]" data-list-title>{t('libraryList.search')}</h1>
                <form
                    className="px-4"
                    onSubmit={event => {
                        event.preventDefault();
                        search(value);
                    }}
                >
                    <label className="flex h-12 items-center gap-2.5 rounded-2xl bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] px-4 focus-within:ring-2 focus-within:ring-[color-mix(in_srgb,var(--text-accent)_45%,transparent)]">
                        <Search size={19} className="shrink-0 opacity-55" aria-hidden />
                        <input
                            value={value}
                            onChange={event => setValue(event.target.value)}
                            enterKeyHint="search"
                            placeholder={t('libraryList.phoneSearchPlaceholder')}
                            aria-label={t('libraryList.search')}
                            data-list-search
                            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:opacity-45"
                            style={{ color: 'var(--text-primary)' }}
                        />
                        {value && (
                            <button type="button" aria-label={t('libraryList.clearFilter')} onClick={() => setValue('')} className="grid h-7 w-7 place-items-center rounded-full opacity-50">
                                <X size={16} />
                            </button>
                        )}
                    </label>
                </form>

                {history.length > 0 && (
                    <>
                        <div className="flex items-end gap-2 px-5 pb-2 pt-6">
                            <h2 className="min-w-0 flex-1 truncate text-[19px] font-bold">{t('libraryList.recentSearches')}</h2>
                            <button type="button" onClick={clearHistory} className="text-[13px] font-medium" style={{ color: 'var(--text-accent)' }}>{t('libraryList.clearSearches')}</button>
                        </div>
                        <div className="flex flex-wrap gap-2 px-4">
                            {history.slice(0, 12).map(query => (
                                <button
                                    key={query}
                                    type="button"
                                    onClick={() => search(query)}
                                    className="phone-pressable flex h-9 max-w-full items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] px-3.5 text-[13.5px]"
                                >
                                    <Clock3 size={14} className="shrink-0 opacity-45" />
                                    <span className="truncate">{query}</span>
                                </button>
                            ))}
                        </div>
                    </>
                )}

                <h2 className="px-5 pb-3 pt-7 text-[19px] font-bold">{t('libraryList.browse')}</h2>
                <div className="grid grid-cols-2 gap-3 px-4">
                    {tiles.map(tile => (
                        <button
                            key={tile.id}
                            type="button"
                            onClick={event => void tile.onClick(event.currentTarget)}
                            data-list-browse-tile={tile.id}
                            className="phone-pressable relative flex h-[104px] flex-col justify-end overflow-hidden rounded-[18px] p-3.5 text-left text-white shadow-[0_12px_24px_-14px_rgba(0,0,0,0.6)]"
                            style={{ background: tileBackground(tile.color) }}
                        >
                            {tile.icon && <span className="absolute right-3 top-3 opacity-80">{tile.icon}</span>}
                            <span className="block truncate text-[16px] font-bold leading-5">{tile.label}</span>
                            {tile.hint && <span className="mt-0.5 block truncate text-[12px] text-white/70">{tile.hint}</span>}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default PhoneSearch;
