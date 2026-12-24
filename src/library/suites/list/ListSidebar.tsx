import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Eye, EyeOff, HardDrive, House, Library, ListMusic, Server, SlidersHorizontal } from 'lucide-react';
import type { ProviderAccountSummary } from '../../../types/onlineMusic';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import { buildOnlinePlaylistCards } from '../../core/home/homeCards';
import { useHiddenCollections } from '../../core/collection/useHiddenCollections';
import { filterDirectoryByVisibility, isDirectoryItemHidden, isHideableDirectoryItem } from '../../core/directory/directoryVisibility';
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
import { useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import ListCover from './ListCover';
import { leaveToHome, openFromSidebar, useListShellStore } from './listShellStore';

// src/library/suites/list/ListSidebar.tsx
// 侧栏的内容：主页、我的音乐，我的（Folia 歌单、本地、Navidrome），平台（每家一行，点开就是它的歌单，所有已登录的平台
// 同时看得到，不用先切平台）。搜索框在 ListSidebarSearch。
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
    /** 隐藏着的（在「显示已隐藏」里）：画淡。 */
    dim?: boolean;
    name?: string;
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
};

export const Row: React.FC<RowProps> = ({ icon, label, compact, active, indent, trailing, hint, dim, name, onClick }) => (
    <div className={`group/row relative flex items-center rounded-lg ${active ? 'bg-[color-mix(in_srgb,var(--text-primary)_12%,transparent)]' : 'hover:bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]'}`}>
        <button
            type="button"
            onClick={onClick}
            title={compact ? label : hint}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            data-list-nav={name}
            className={`flex h-9 min-w-0 flex-1 items-center gap-2.5 text-left text-[13px] ${compact ? 'justify-center' : indent ? 'pl-9 pr-2' : 'px-2.5'} ${active ? 'font-semibold' : ''} ${dim ? 'opacity-45' : ''}`}
        >
            <span className="grid h-5 w-5 shrink-0 place-items-center">{icon}</span>
            {!compact && <span className="min-w-0 flex-1 truncate">{label}</span>}
        </button>
        {!compact && trailing}
    </div>
);

/** 行尾悬停才出现的小圆键；键盘走到时也出现。 */
const RowAction: React.FC<{ label: string; name: string; onClick: (event: React.MouseEvent<HTMLButtonElement>) => void; children: React.ReactNode }> = ({ label, name, onClick, children }) => (
    <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        data-list-row-tool={name}
        className="mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-full opacity-0 transition-opacity hover:bg-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] focus-visible:opacity-80 group-hover/row:opacity-55 group-hover/row:hover:opacity-100"
    >
        {children}
    </button>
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
    const [showsHidden, setShowsHidden] = useState(false);
    const cards = isPlatformHidden ? [] : buildOnlinePlaylistCards(provider.collections, t);
    const hiddenCount = cards.filter(card => isDirectoryItemHidden(card, hiddenIds)).length;
    const shownCards = filterDirectoryByVisibility(cards, hiddenIds, showsHidden ? 'manage' : 'browse');
    const hasCards = cards.length > 0;
    const stored = useListShellStore(state => state.expandedProviders[provider.providerId]);
    const toggle = useListShellStore(state => state.toggleProvider);
    // 默认都收着，点开过的记住。
    const expanded = !compact && hasCards && (stored ?? false);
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
                    <>
                        {(status === 'signed-in' || status === 'ran-out') && (
                            <RowAction name={`manage:${provider.providerId}`} label={t('account.manageSource', { provider: label })} onClick={event => openLoginWindow(provider.providerId, event.currentTarget)}>
                                <SlidersHorizontal size={14} />
                            </RowAction>
                        )}
                        {isPlatformHidden && status === 'signed-in' && <span className="shrink-0 pr-2.5 text-[11px] opacity-40">{t('account.platformHiddenBadge')}</span>}
                        {hasCards
                            ? <ExpandButton expanded={expanded} label={t('libraryList.togglePlaylists', { name: label })} onClick={() => toggle(provider.providerId, !expanded)} />
                            : statusKey ? <span className="shrink-0 pr-2.5 text-[11px] opacity-40">{t(statusKey)}</span> : null}
                    </>
                )}
            />
            {expanded && shownCards.map(card => {
                const collection = createOnlineGridViewCollection({ ...(card.raw as object), type: card.type }, provider.providerId);
                const isHidden = isDirectoryItemHidden(card, hiddenIds);
                const hideLabel = t(isHidden ? 'libraryList.unhidePlaylist' : 'libraryList.hidePlaylist', { name: card.name });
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
                        dim={isHidden}
                        trailing={isHideableDirectoryItem(card) ? (
                            <RowAction name={`hide:${card.id}`} label={hideLabel} onClick={() => toggleHidden(card)}>
                                {isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                            </RowAction>
                        ) : undefined}
                    />
                );
            })}
            {expanded && hiddenCount > 0 && (
                <button type="button" onClick={() => setShowsHidden(shown => !shown)} data-list-show-hidden={provider.providerId} className="flex h-8 w-full items-center gap-2.5 rounded-lg pl-9 pr-2 text-left text-[12px] opacity-50 hover:opacity-90">
                    <span className="grid h-5 w-5 shrink-0 place-items-center">{showsHidden ? <EyeOff size={13} /> : <Eye size={13} />}</span>
                    <span className="truncate">{showsHidden ? t('libraryList.concealHiddenPlaylists') : t('libraryList.restoreHiddenPlaylists', { count: hiddenCount })}</span>
                </button>
            )}
        </>
    );
};

export const Sidebar: React.FC<{ home: LibraryHomeSurfaceProps; compact: boolean }> = ({ home, compact }) => {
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
    const atHome = !openKey && !isSearchOpen;
    const isBrowsing = atHome && view === 'browse';
    const goView = (next: 'home' | 'mine') => {
        home.onNativeTabSelected?.();
        useSearchNavigationStore.getState().hideSearchOverlay();
        useListShellStore.getState().setView(next);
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
                <Row compact={compact} active={atHome && view === 'home'} name="home" label={t('libraryList.phoneHome')} icon={<House size={18} />} onClick={() => goView('home')} />
                <Row compact={compact} active={atHome && view === 'mine'} name="mine" label={t('libraryList.myMusic')} icon={<Library size={18} />} onClick={() => goView('mine')} />
            </div>
            <Heading compact={compact}>{t('libraryList.mine')}</Heading>
            <Row
                compact={compact}
                active={isBrowsing && group === 'folia'}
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
            <Row compact={compact} active={isBrowsing && group === 'local'} name="local" label={t('libraryList.local')} icon={<HardDrive size={17} />} onClick={() => go('local')} />
            <Row
                compact={compact}
                active={isBrowsing && group === 'navidrome'}
                name="navidrome"
                label={t('libraryList.server')}
                icon={<Server size={17} />}
                trailing={home.navidromeEnabled ? (
                    <RowAction name="manage:navidrome" label={t('account.manageSource', { provider: t('libraryList.server') })} onClick={() => openSettings('options', 'integration')}>
                        <SlidersHorizontal size={14} />
                    </RowAction>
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
                    active={isBrowsing && group === 'online' && provider.providerId === activeProviderId}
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
