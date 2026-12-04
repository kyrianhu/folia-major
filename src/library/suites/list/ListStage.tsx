import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, HardDrive, Library, ListMusic, Search, Server, Settings } from 'lucide-react';
import type { ProviderAccountSummary } from '../../../types/onlineMusic';
import type { LibraryHomeSurfaceProps, LibrarySuiteStageProps } from '../../core/suite/suite.contract';
import { buildOnlinePlaylistCards } from '../../core/home/homeCards';
import { useHiddenCollections } from '../../core/collection/useHiddenCollections';
import { filterDirectoryByVisibility } from '../../core/directory/directoryVisibility';
import { collectionKey } from '../../core/collection/collectionIdentity';
import { useLibraryAccountProviders } from '../../core/account/useLibraryAccount';
import { useLibraryHomeFolia } from '../../core/home/useLibraryHomeFolia';
import { homeGroupOfTab } from '../../core/home/homeSources';
import { createOnlineGridViewCollection } from '../../../components/app/home/gridViewCollectionAdapters';
import { openLoginWindow } from '../../../components/login/loginWindowStore';
import { AccountPicture, PlatformMark } from '../../../components/login/PlatformMark';
import { orderRows, rowStatus, type RowStatus } from '../../../components/login/platformRows';
import { settingsTokens } from '../../../components/modal/settings/kit/kitTheme';
import { providerDisplayName } from '../../../i18n/providerName';
import { openSettings } from '../../../stores/useSettingsModalStore';
import { ALL_SEARCH_SOURCES, useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import ListCover from './ListCover';
import { LIST_RAIL_COMPACT_WIDTH, LIST_RAIL_WIDTH, useListPhone, useListRailCompact, useListRailVariable, useListTabbarVariable } from './listLayout';
import ListPhoneNav from './ListPhoneNav';
import { leaveToHome, openFromSidebar, useListShellStore } from './listShellStore';
import './list.css';

// src/library/suites/list/ListStage.tsx
// 列表界面的常驻舞台：左边的侧栏。首页、集合、歌手页换来换去，它不重挂。从上到下是搜索框、我的（Folia 歌单、本地、
// Navidrome）、平台（每家一行，点开就是它的歌单，所有已登录的平台同时看得到，不用先切平台），最下面是设置。
// 平台的登录、切换都走账户 controller 与共用的登录窗口；打开歌单交给宿主（在集合里先退回首页再打开）。
// 手机上不画侧栏：同样的搜索框与导航放进底部页签拉起的一整页（ListPhoneNav）。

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

const Row: React.FC<RowProps> = ({ icon, label, compact, active, indent, trailing, hint, name, onClick }) => (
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
    const { hiddenIds } = useHiddenCollections(`online:${provider.providerId}`);
    const cards = filterDirectoryByVisibility(buildOnlinePlaylistCards(provider.collections, t), hiddenIds, 'browse');
    const stored = useListShellStore(state => state.expandedProviders[provider.providerId]);
    const toggle = useListShellStore(state => state.toggleProvider);
    const expanded = !compact && cards.length > 0 && (stored ?? active);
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
                trailing={cards.length > 0
                    ? <ExpandButton expanded={expanded} label={t('libraryList.togglePlaylists', { name: label })} onClick={() => toggle(provider.providerId, !expanded)} />
                    : statusKey ? <span className="shrink-0 pr-2.5 text-[11px] opacity-40">{t(statusKey)}</span> : null}
            />
            {expanded && cards.map(card => {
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
                    />
                );
            })}
        </>
    );
};

const Sidebar: React.FC<{ home: LibraryHomeSurfaceProps; compact: boolean }> = ({ home, compact }) => {
    const { t } = useTranslation();
    const { providers, activeProviderId } = useLibraryAccountProviders(home.account);
    const tab = useSearchNavigationStore(state => state.homeViewTab);
    const isSearchOpen = useSearchNavigationStore(state => state.isSearchOpen);
    const openCollection = useListShellStore(state => state.openCollection);
    const foliaExpanded = useListShellStore(state => state.expandedProviders['folia:'] ?? true);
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
            <div className="pt-2">
                <Row compact={compact} active={isMine} name="mine" label={t('libraryList.myMusic')} icon={<Library size={18} />} onClick={goMine} />
            </div>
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
                trailing={home.navidromeEnabled ? null : <span className="shrink-0 pr-2.5 text-[11px] opacity-40">{t('libraryList.notConnected')}</span>}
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

/** 侧栏顶上的搜索框：默认一次搜所有来源（本地、Navidrome、登录着的平台）。 */
const SidebarSearch: React.FC<{ home: LibraryHomeSurfaceProps; compact: boolean }> = ({ home, compact }) => {
    const { t } = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);
    const submittedQuery = useSearchNavigationStore(state => state.searchQuery);
    const [value, setValue] = useState(submittedQuery);
    useEffect(() => setValue(submittedQuery), [submittedQuery]);

    const submit = async () => {
        const query = value.trim();
        if (!query) return;
        inputRef.current?.blur();
        const store = useSearchNavigationStore.getState();
        const source = store.searchSourceTab || ALL_SEARCH_SOURCES;
        store.setSearchQuery(query);
        leaveToHome();
        // 这一处要的就是搜索页：退回首页后别把它收起来。
        useListShellStore.getState().setHideSearchAfterPop(false);
        const didSearch = await store.submitSearch({
            query,
            sourceTab: source,
            deps: { localSongs: home.localSongs, localLibraryCatalog: home.localLibraryCatalog, t: (key, fallback) => t(key, fallback ?? '') },
        });
        if (didSearch) home.onSearchCommitted(query, source);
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

const ListStage: React.FC<LibrarySuiteStageProps> = ({ theme, isDaylight, navigation, reportPlayerOcclusion }) => {
    const { t } = useTranslation();
    const home = useListShellStore(state => state.home);
    const pending = useListShellStore(state => state.pendingCollection);
    const narrow = useListRailCompact();
    const phone = useListPhone();
    // 手机上侧栏的内容在拉起的一整页里，要完整的一行一行，不是只有图标的窄条。
    const compact = narrow && !phone;
    const width = phone ? 0 : compact ? LIST_RAIL_COMPACT_WIDTH : LIST_RAIL_WIDTH;
    useListRailVariable(width);
    useListTabbarVariable(phone);
    const setPhoneSheet = useListShellStore(state => state.setPhoneSheet);
    useEffect(() => {
        if (!phone) setPhoneSheet(null);
    }, [phone, setPhoneSheet]);

    // 列表界面是实色的，完全盖住播放页：下面的歌词动画不必再跑。
    useEffect(() => reportPlayerOcclusion(true), [reportPlayerOcclusion]);

    // 从集合退回首页时宿主照历史把搜索页恢复了出来：侧栏的去处不要它（要在打开下一个集合之前收起）。
    const hideSearchAfterPop = useListShellStore(state => state.hideSearchAfterPop);
    useEffect(() => {
        if (!hideSearchAfterPop || navigation.depth > 0) return;
        useListShellStore.getState().setHideSearchAfterPop(false);
        useSearchNavigationStore.getState().hideSearchOverlay();
    }, [hideSearchAfterPop, navigation.depth]);

    // 侧栏在集合里换位置：先退回首页（弹栈是异步的），退到了再打开新的。
    useEffect(() => {
        if (!pending || navigation.depth > 0 || !home) return;
        useListShellStore.getState().setPendingCollection(null);
        home.onOpenGridView(pending);
    }, [home, navigation.depth, pending]);

    const surfaceStyle = {
        ...settingsTokens(isDaylight, theme),
        '--login-edge': 'var(--bg-color)',
        color: 'var(--text-primary)',
        backgroundColor: 'color-mix(in srgb, var(--text-primary) 4%, var(--bg-color))',
    } as React.CSSProperties;

    if (phone) {
        return (
            <div data-library-stage="list" data-list-phone>
                <ListPhoneNav
                    home={home}
                    style={surfaceStyle}
                    sheet={home ? (
                        <>
                            <SidebarSearch home={home} compact={false} />
                            <Sidebar home={home} compact={false} />
                        </>
                    ) : null}
                />
            </div>
        );
    }

    return (
        <aside
            data-library-stage="list"
            className="fixed left-0 top-0 z-[112] flex flex-col border-r border-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] pt-11"
            style={{
                ...settingsTokens(isDaylight, theme),
                '--login-edge': 'var(--bg-color)',
                width,
                bottom: 'var(--docked-player-height, 0px)',
                color: 'var(--text-primary)',
                backgroundColor: 'color-mix(in srgb, var(--text-primary) 4%, var(--bg-color))',
            } as React.CSSProperties}
        >
            {home ? (
                <>
                    <SidebarSearch home={home} compact={compact} />
                    <Sidebar home={home} compact={compact} />
                </>
            ) : <div className="flex-1" />}
            <div className="shrink-0 px-2 py-2">
                <Row compact={compact} name="settings" label={t('libraryList.settings')} icon={<Settings size={17} />} onClick={() => openSettings('options')} />
            </div>
        </aside>
    );
};

export default ListStage;
