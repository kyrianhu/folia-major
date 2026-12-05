import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Eye, EyeOff, HardDrive, Library, ListMusic, Search, Server, SlidersHorizontal } from 'lucide-react';
import type { ProviderAccountSummary } from '../../../types/onlineMusic';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import { buildOnlinePlaylistCards } from '../../core/home/homeCards';
import { useHiddenCollections } from '../../core/collection/useHiddenCollections';
import { filterDirectoryByVisibility, isHideableDirectoryItem } from '../../core/directory/directoryVisibility';
import { collectionKey } from '../../core/collection/collectionIdentity';
import { useLibraryAccountProviders } from '../../core/account/useLibraryAccount';
import { useLibraryHomeFolia } from '../../core/home/useLibraryHomeFolia';
import { homeGroupOfTab } from '../../core/home/homeSources';
import { createOnlineGridViewCollection } from '../../../components/app/home/gridViewCollectionAdapters';
import { openLoginWindow } from '../../../components/login/loginWindowStore';
import { AccountPicture, PlatformMark } from '../../../components/login/PlatformMark';
import { orderRows, rowStatus, type RowStatus } from '../../../components/login/platformRows';
import { providerDisplayName } from '../../../i18n/providerName';
import { openSettings } from '../../../stores/useSettingsModalStore';
import { useHiddenLibraryPlatformsStore } from '../../../stores/useHiddenLibraryPlatformsStore';
import { ALL_SEARCH_SOURCES, useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import ListCover from './ListCover';
import { leaveToHome, openFromSidebar, useListShellStore } from './listShellStore';

// src/library/suites/list/ListSidebar.tsx
// 侧栏的内容：搜索框，我的（总表、Folia 歌单、本地、Navidrome），平台（每家一行，点开就是它的歌单，所有已登录的平台
// 同时看得到，不用先切平台）。桌面画在舞台的侧栏里；手机画在「资料库」页签里（不要「我的音乐」那一行，资料库自己有入口）。
// 平台的登录、切换都走账户 controller 与共用的登录窗口；打开歌单交给宿主（在集合里先退回首页再打开）。

const STATUS_KEYS: Partial<Record<RowStatus, string>> = {
    'ran-out': 'libraryList.statusRanOut',
    'signed-out': 'libraryList.statusSignedOut',
    off: 'libraryList.statusOff',
    checking: 'login.rowChecking',
};

type RowProps = {
    icon: React.ReactNode;
    label: string;
    compact: boolean;
    active?: boolean;
    indent?: boolean;
    trailing?: React.ReactNode;
    hint?: string;
    name?: string;
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
};

export const Row: React.FC<RowProps> = ({ icon, label, compact, active, indent, trailing, hint, name, onClick }) => (
    <div className={`group/row relative flex items-center rounded-lg ${active ? 'bg-[color-mix(in_srgb,var(--text-primary)_12%,transparent)]' : 'hover:bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]'}`}>
        <button
            type="button"
            onClick={onClick}
            title={compact ? label : hint}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            data-list-nav={name}
            className={`flex h-9 min-w-0 flex-1 items-center gap-2.5 text-left text-[13px] ${compact ? 'justify-center' : indent ? 'pl-9 pr-2' : 'px-2.5'} ${active ? 'font-semibold' : ''}`}
        >
            <span className="grid h-5 w-5 shrink-0 place-items-center">{icon}</span>
            {!compact && <span className="min-w-0 flex-1 truncate">{label}</span>}
        </button>
        {!compact && trailing}
    </div>
);

const Heading: React.FC<{ compact: boolean; children: React.ReactNode }> = ({ compact, children }) => (
    compact
        ? <div className="mx-3 my-2 h-px bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)]" />
        : <p className="px-2.5 pb-1 pt-4 text-[11px] font-semibold opacity-45">{children}</p>
);

const ExpandButton: React.FC<{ expanded: boolean; label: string; onClick: () => void }> = ({ expanded, label, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        aria-expanded={expanded}
        aria-label={label}
        data-list-expand
        className="mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-full opacity-45 hover:bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] hover:opacity-100"
    >
        <ChevronRight size={15} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} />
    </button>
);

/** 一个平台：一行，展开是它的歌单。 */
const ProviderSection: React.FC<{
    provider: ProviderAccountSummary;
    home: LibraryHomeSurfaceProps;
    compact: boolean;
    active: boolean;
    openKey: string;
}> = ({ provider, home, compact, active, openKey }) => {
    const { t } = useTranslation();
    const status = rowStatus(provider);
    const label = providerDisplayName(t, provider, provider.providerId);
    const isPlatformHidden = useHiddenLibraryPlatformsStore(state => state.hiddenProviders.includes(provider.providerId));
    const { hiddenIds, toggleHidden } = useHiddenCollections(`online:${provider.providerId}`);
    const allCards = buildOnlinePlaylistCards(provider.collections, t);
    const visibleCards = isPlatformHidden ? [] : filterDirectoryByVisibility(allCards, hiddenIds, 'browse');
    const hiddenCards = isPlatformHidden ? [] : allCards.filter(card => hiddenIds.has(String(card.id)));
    const hasExpandableItems = !isPlatformHidden && (visibleCards.length > 0 || hiddenCards.length > 0);
    const stored = useListShellStore(state => state.expandedProviders[provider.providerId]);
    const toggle = useListShellStore(state => state.toggleProvider);
    // 资料库内所有文件夹与平台歌单默认保持收起状态，仅在用户手动点开后展开。
    const expanded = !compact && hasExpandableItems && (stored ?? false);
    const statusKey = STATUS_KEYS[status];

    const select = async (event: React.MouseEvent<HTMLButtonElement>) => {
        const pressed = event.currentTarget;
        if (status === 'signed-out' || status === 'ran-out') {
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
        const search = useSearchNavigationStore.getState();
        search.hideSearchOverlay();
        search.setHomeViewTab('playlist');
        useListShellStore.getState().setView('browse');
        leaveToHome();
    };

    return (
        <>
            <Row
                compact={compact}
                active={active && !openKey}
                name={`provider:${provider.providerId}`}
                label={label}
                hint={statusKey ? t(statusKey) : undefined}
                icon={status === 'signed-in' && provider.user
                    ? <AccountPicture user={provider.user} size={20} />
                    : <PlatformMark providerId={provider.providerId} label={label} size={20} ranOut={status === 'ran-out'} />}
                onClick={event => void select(event)}
                trailing={(
                    <div className="flex shrink-0 items-center gap-0.5">
                        {isPlatformHidden && status === 'signed-in' && (
                            <span className="mr-1 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] px-2 py-0.5 text-[10.5px] opacity-55">
                                {t('account.platformHiddenBadge')}
                            </span>
                        )}
                        {(status === 'signed-in' || status === 'ran-out') && (
                            <button
                                type="button"
                                onClick={event => {
                                    event.stopPropagation();
                                    openLoginWindow(provider.providerId, event.currentTarget);
                                }}
                                aria-label={t('account.manageSource', { provider: label })}
                                title={t('account.manageSource', { provider: label })}
                                data-list-provider-manage={provider.providerId}
                                className="ph-press mr-0.5 flex h-7 items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] px-2.5 text-[11px] font-medium opacity-75 hover:opacity-100"
                            >
                                <SlidersHorizontal size={12} />
                                <span>{t('account.manageShort')}</span>
                            </button>
                        )}
                        {hasExpandableItems
                            ? <ExpandButton expanded={expanded} label={t('libraryList.togglePlaylists', { name: label })} onClick={() => toggle(provider.providerId, !expanded)} />
                            : statusKey && status !== 'ran-out' ? <span className="shrink-0 pr-2.5 text-[11px] opacity-40">{t(statusKey)}</span> : null}
                    </div>
                )}
            />
            {expanded && visibleCards.map(card => {
                const collection = createOnlineGridViewCollection({ ...(card.raw as object), type: card.type }, provider.providerId);
                return (
                    <Row
                        key={card.id}
                        compact={false}
                        indent
                        active={openKey === collectionKey(collection)}
                        name={`playlist:${provider.providerId}:${card.id}`}
                        label={card.name}
                        icon={<ListCover url={card.coverUrl} size={20} kind="collection" className="h-5 w-5 !rounded" />}
                        onClick={() => {
                            useSearchNavigationStore.getState().hideSearchOverlay();
                            openFromSidebar(collection);
                        }}
                        trailing={isHideableDirectoryItem(card) ? (
                            <button
                                type="button"
                                onClick={event => {
                                    event.stopPropagation();
                                    toggleHidden(card);
                                }}
                                aria-label={t('libraryList.hidePlaylist', { name: card.name })}
                                title={t('libraryList.hidePlaylist', { name: card.name })}
                                className="mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-full opacity-35 hover:bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] hover:opacity-90"
                            >
                                <EyeOff size={14} />
                            </button>
                        ) : undefined}
                    />
                );
            })}
            {expanded && hiddenCards.length > 0 && (
                <div className="pl-10 pr-2 py-1">
                    <button
                        type="button"
                        onClick={() => hiddenCards.forEach(card => toggleHidden(card))}
                        className="ph-press inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] px-3 py-1 text-[11.5px] opacity-65 hover:opacity-100"
                    >
                        <Eye size={13} />
                        <span>{t('libraryList.restoreHiddenPlaylists', { count: hiddenCards.length })}</span>
                    </button>
                </div>
            )}
        </>
    );
};

export const Sidebar: React.FC<{ home: LibraryHomeSurfaceProps; compact: boolean; showMine?: boolean }> = ({ home, compact, showMine = true }) => {
    const { t } = useTranslation();
    const { providers, activeProviderId } = useLibraryAccountProviders(home.account);
    const tab = useSearchNavigationStore(state => state.homeViewTab);
    const isSearchOpen = useSearchNavigationStore(state => state.isSearchOpen);
    const openCollection = useListShellStore(state => state.openCollection);
    const foliaExpanded = useListShellStore(state => state.expandedProviders['folia:'] ?? false);
    const toggle = useListShellStore(state => state.toggleProvider);
    const folia = useLibraryHomeFolia({ playlists: home.localPlaylists, localSongs: home.localSongs });
    const group = homeGroupOfTab(tab);
    const openKey = openCollection ? collectionKey(openCollection) : '';
    const view = useListShellStore(state => state.view);
    const isHome = !openKey && !isSearchOpen && view === 'browse';
    const isMine = !openKey && !isSearchOpen && view === 'mine';
    const goMine = () => {
        home.onNativeTabSelected?.();
        useSearchNavigationStore.getState().hideSearchOverlay();
        useListShellStore.getState().setView('mine');
        leaveToHome();
    };

    const go = (next: 'folia' | 'local' | 'navidrome') => {
        home.onNativeTabSelected?.();
        const search = useSearchNavigationStore.getState();
        search.hideSearchOverlay();
        search.setHomeViewTab(next);
        useListShellStore.getState().setView('browse');
        leaveToHome();
    };
    const rows = orderRows(providers, null);

    return (
        <nav aria-label={t('libraryList.sidebar')} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {showMine && (
                <div className="pt-2">
                    <Row compact={compact} active={isMine} name="mine" label={t('libraryList.myMusic')} icon={<Library size={18} />} onClick={goMine} />
                </div>
            )}
            <Heading compact={compact}>{t('libraryList.mine')}</Heading>
            <Row
                compact={compact}
                active={isHome && group === 'folia'}
                name="folia"
                label={t('libraryList.foliaPlaylists')}
                icon={<ListMusic size={18} />}
                onClick={() => go('folia')}
                trailing={folia.groups.length > 0
                    ? <ExpandButton expanded={foliaExpanded} label={t('libraryList.togglePlaylists', { name: t('libraryList.foliaPlaylists') })} onClick={() => toggle('folia:', !foliaExpanded)} />
                    : null}
            />
            {!compact && foliaExpanded && folia.groups.map((entry, index) => (
                <Row
                    key={entry.id}
                    compact={false}
                    indent
                    active={openCollection?.source === 'local' && openCollection.id === entry.id}
                    name={`folia:${entry.id}`}
                    label={entry.name}
                    icon={<ListCover url={folia.cards[index]?.coverUrl} size={20} kind="collection" className="h-5 w-5 !rounded" />}
                    onClick={() => {
                        useSearchNavigationStore.getState().hideSearchOverlay();
                        home.homeResources.actions.openLocalGroup(entry, openFromSidebar);
                    }}
                />
            ))}
            <Row compact={compact} active={isHome && group === 'local'} name="local" label={t('libraryList.local')} icon={<HardDrive size={17} />} onClick={() => go('local')} />
            <Row
                compact={compact}
                active={isHome && group === 'navidrome'}
                name="navidrome"
                label={t('libraryList.server')}
                icon={<Server size={17} />}
                trailing={home.navidromeEnabled ? (
                    <button
                        type="button"
                        onClick={event => {
                            event.stopPropagation();
                            openSettings('options', 'integration');
                        }}
                        aria-label={t('account.manageSource', { provider: t('libraryList.server') })}
                        title={t('account.manageSource', { provider: t('libraryList.server') })}
                        className="ph-press mr-1.5 flex h-7 items-center gap-1 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] px-2.5 text-[11px] font-medium opacity-75 hover:opacity-100"
                    >
                        <SlidersHorizontal size={12} />
                        <span>{t('account.manageShort')}</span>
                    </button>
                ) : <span className="shrink-0 pr-2.5 text-[11px] opacity-40">{t('libraryList.notConnected')}</span>}
                onClick={() => (home.navidromeEnabled ? go('navidrome') : openSettings('options', 'integration'))}
            />
            <Heading compact={compact}>{t('libraryList.platforms')}</Heading>
            {rows.map(provider => (
                <ProviderSection
                    key={provider.providerId}
                    provider={provider}
                    home={home}
                    compact={compact}
                    active={isHome && group === 'online' && provider.providerId === activeProviderId}
                    openKey={openKey}
                />
            ))}
            {rows.length === 0 && !compact && (
                <button type="button" onClick={() => openSettings('options', 'sources', null, 'sourceList')} className="px-2.5 py-1 text-left text-[12px] underline opacity-60">
                    {t('libraryList.openSources')}
                </button>
            )}
        </nav>
    );
};

/** 搜一次（默认所有来源），打开搜索页。侧栏的搜索框和手机的「搜索」页签共用。 */
export const submitListSearch = async (
    home: LibraryHomeSurfaceProps,
    raw: string,
    t: (key: string, fallback?: string) => string,
): Promise<void> => {
    const query = raw.trim();
    if (!query) return;
    const store = useSearchNavigationStore.getState();
    const source = store.searchSourceTab || ALL_SEARCH_SOURCES;
    store.setSearchQuery(query);
    leaveToHome();
    // 这一处要的就是搜索页：退回首页后别把它收起来。
    useListShellStore.getState().setHideSearchAfterPop(false);
    const didSearch = await store.submitSearch({
        query,
        sourceTab: source,
        deps: { localSongs: home.localSongs, localLibraryCatalog: home.localLibraryCatalog, t: (key, fallback) => t(key, fallback) },
    });
    if (didSearch) home.onSearchCommitted(query, source);
};

/** 侧栏顶上的搜索框：默认一次搜所有来源（本地、Navidrome、登录着的平台）。 */
export const SidebarSearch: React.FC<{ home: LibraryHomeSurfaceProps; compact: boolean }> = ({ home, compact }) => {
    const { t } = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);
    const submittedQuery = useSearchNavigationStore(state => state.searchQuery);
    const [value, setValue] = useState(submittedQuery);
    useEffect(() => setValue(submittedQuery), [submittedQuery]);

    const submit = async () => {
        inputRef.current?.blur();
        await submitListSearch(home, value, (key, fallback) => t(key, fallback ?? ''));
    };

    if (compact) {
        return (
            <div className="px-2 pb-1">
                <Row
                    compact
                    name="search"
                    label={t('libraryList.search')}
                    icon={<Search size={18} />}
                    onClick={() => {
                        const store = useSearchNavigationStore.getState();
                        home.onSearchCommitted(store.searchQuery, store.searchSourceTab || ALL_SEARCH_SOURCES);
                    }}
                />
            </div>
        );
    }
    return (
        <form
            className="px-3 pb-1"
            onSubmit={event => {
                event.preventDefault();
                void submit();
            }}
        >
            <label className="flex h-9 items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] px-3 focus-within:ring-1 focus-within:ring-[color-mix(in_srgb,var(--text-primary)_30%,transparent)]">
                <Search size={15} className="shrink-0 opacity-50" aria-hidden />
                <input
                    ref={inputRef}
                    value={value}
                    onChange={event => setValue(event.target.value)}
                    placeholder={t('libraryList.searchPlaceholder')}
                    aria-label={t('libraryList.search')}
                    data-list-search
                    className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-45"
                    style={{ color: 'var(--text-primary)' }}
                />
            </label>
        </form>
    );
};

