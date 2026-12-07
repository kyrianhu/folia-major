import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotionFor } from '../../../hooks/useReducedMotionFor';
import { ChevronLeft, FileUp, FolderPlus, ListMusic, ListPlus, Loader2, RefreshCw, Smartphone } from 'lucide-react';
import type { LocalLibraryGroup } from '../../../types';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import type { LibraryHomeCard, LibraryHomeTabKey } from '../../core/home/homeModel.contract';
import { filterDirectoryByVisibility } from '../../core/directory/directoryVisibility';
import { useHiddenCollections } from '../../core/collection/useHiddenCollections';
import { useLibraryHomeSources } from '../../core/home/useLibraryHomeSources';
import { useLibraryHomeOnline } from '../../core/home/online/useLibraryHomeOnline';
import { useLibraryHomeActions } from '../../core/home/useLibraryHomeActions';
import { useLibraryHomeFolia } from '../../core/home/useLibraryHomeFolia';
import { useLibraryHomeLocal, useLocalDirectoryTrees } from '../../core/home/useLibraryHomeLocal';
import { useLibraryHomeNavidrome } from '../../core/home/navidrome/useLibraryHomeNavidrome';
import { isNavidromeHomeSection, resolveNavidromeCollectionType } from '../../core/home/navidrome/navidromeHomeModel';
import { useLibraryHomeDirectory } from '../../core/home/useLibraryHomeDirectory';
import { useLibraryHomeListRegistration, useLibraryHomeTabsRegistration } from '../../core/home/useLibraryHomeSurfaceRegistration';
import { LOCAL_ALL_SONGS_ID } from '../../core/home/localHomeModel';
import { createOnlineGridViewCollection } from '../../../components/app/home/gridViewCollectionAdapters';
import ExploreSurface from '../../../components/app/home/explore/ExploreSurface';
import HomeLoginPanel from '../../../components/login/HomeLoginPanel';
import { closeLoginWindow, useLoginWindowStore } from '../../../components/login/loginWindowStore';
import { openFoliaPlaylistDialog } from '../../../components/folia-playlists/foliaPlaylistDialogStore';
import { openSettings, useSettingsModalStore } from '../../../stores/useSettingsModalStore';
import { useAppViewStore } from '../../../stores/useAppViewStore';
import { useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import { IS_ANDROID_WEBVIEW } from '../../../utils/platform';
import ListCardGrid from './ListCardGrid';
import ListFilterInput from './ListFilterInput';
import { LIST_TITLEBAR_GUTTER, ListButton, ListTabs, type ListTab } from './ListPageHeader';
import { LIST_CONTENT_STYLE, useListPhone } from './listLayout';
import { useListShellStore, type PhoneTab } from './listShellStore';
import ListMine from './mine/ListMine';
import { useUnifiedLibraryDriver } from './mine/useMineData';
import PhoneHome from './phone/PhoneHome';
import PhoneLibrary from './phone/PhoneLibrary';
import PhoneSearch from './phone/PhoneSearch';
import PhoneLibrarySuitePrompt from './phone/PhoneLibrarySuitePrompt';
import { sharedAxisX } from './phone/phoneMotion';
import { isPhoneStripPageShown, PHONE_TAB_SLIDE_MS, phoneTabIndex, phoneTabPageTranslate, phoneTabSlideTransition, usePhoneDockStore } from '../../../stores/usePhoneDockStore';
import './list.css';

// src/library/suites/list/ListHome.tsx
// 首页内容区：侧栏选中的那一块（某个平台的歌单 / 推荐 / 探索 / 专辑，Folia 歌单，本地曲库，Navidrome）。
// 侧栏画在舞台里，这里把首页的数据交给它（listShellStore）。数据、页签、动作都来自 Library Core。

type HomeSection = {
    title: string;
    cards: readonly LibraryHomeCard[];
    kind: 'collection' | 'artist' | 'folder';
    isLoading: boolean;
    emptyText: string;
    onOpen: (card: LibraryHomeCard) => void;
    tabs: ListTab[];
    onSelectTab: (key: string) => void;
    actions: React.ReactNode;
};

/** 文件夹卡片：名字只写最后一级，上级路径写在说明里（名字是从导入根起的整条路径，放不下的正是最有用的那一段）。 */
const folderCard = (card: LibraryHomeCard): LibraryHomeCard => {
    const parts = card.name.replace(/\\/g, '/').split('/').filter(Boolean);
    return parts.length < 2 ? card : { ...card, name: parts[parts.length - 1], description: parts.slice(0, -1).join('/') };
};

const matches = (card: LibraryHomeCard, query: string) => (
    card.name.toLowerCase().includes(query) || Boolean(card.description?.toLowerCase().includes(query))
);

const ListBrowse: React.FC<LibraryHomeSurfaceProps & { onBack?: () => void }> = (props) => {
    const {
        account, user, playlists, cloudPlaylist, navidromeEnabled, localSongs, localLibraryCatalog, localPlaylists,
        localMusicState, setLocalMusicState, homeResources, onOpenGridView, onPlaySong, isInteractive,
    } = props;
    const { t, i18n } = useTranslation();
    const playlistFileRef = useRef<HTMLInputElement>(null);

    const sources = useLibraryHomeSources({ account, user, playlists, cloudPlaylist, navidromeEnabled, folia: true });
    const { tab, setTab, online, tabs, groups, group, noOnlineSources } = sources;
    const onlineList = useLibraryHomeOnline(homeResources, sources);
    const { snapshot: actionState, importBusy, scanPercent } = useLibraryHomeActions(homeResources.actions);
    const folia = useLibraryHomeFolia({ playlists: localPlaylists, localSongs });
    const local = useLibraryHomeLocal({ localSongs, catalog: localLibraryCatalog, activeRow: localMusicState.activeRow });
    const { directoryKey, hiddenScope } = useLibraryHomeDirectory({ tab, providerId: online.providerId, localRow: localMusicState.activeRow });
    const { hiddenIds } = useHiddenCollections(hiddenScope);

    const [filters, setFilters] = useState<Record<string, string>>({});
    const query = filters[directoryKey] ?? '';
    const setQuery = (value: string) => setFilters(previous => ({ ...previous, [directoryKey]: value }));

    const selectTab = (key: LibraryHomeTabKey) => {
        const target = tabs.find(candidate => candidate.key === key);
        if (!target || (target.disabledReason && !groups.some(candidate => candidate.target === key))) return false;
        props.onNativeTabSelected?.();
        setTab(key);
        return true;
    };
    useLibraryHomeTabsRegistration({ getState: () => ({ active: tab, tabs, groups }), setTab: selectTab });

    const openLocal = (card: LibraryHomeCard) => homeResources.actions.openLocalGroup(card.raw as LocalLibraryGroup, onOpenGridView);
    const onlineGroup = groups.find(candidate => candidate.key === 'online');
    const importPlaylist = (
        <ListButton
            name="import-playlist"
            icon={actionState.importingPlaylist ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />}
            title={t('localMusic.importPlaylist')}
            disabled={actionState.importingPlaylist}
            onClick={() => playlistFileRef.current?.click()}
        />
    );

    // 本地曲库为空、还没导入过时的引导里也要这两颗。
    const importFolder = (
        <ListButton
            name="import-folder"
            primary={localSongs.length === 0}
            icon={actionState.importingFolder ? <Loader2 size={16} className="animate-spin" /> : <FolderPlus size={16} />}
            disabled={importBusy}
            onClick={() => void homeResources.actions.importFolder()}
        >
            {actionState.scan?.active ? `${t('options.scanProgress')} ${scanPercent}%` : t('localMusic.importFolder')}
        </ListButton>
    );
    // 安卓：系统媒体库里的歌一键收进来（导入文件夹走系统的文件选择）。桌面没有这一颗。
    const scanDevice = actionState.deviceScanAvailable ? (
        <ListButton
            name="scan-device-music"
            primary={localSongs.length === 0}
            iconOnlyOnPhone={localSongs.length > 0}
            icon={actionState.scanningDevice ? <Loader2 size={16} className="animate-spin" /> : <Smartphone size={16} />}
            disabled={importBusy && !actionState.scanningDevice}
            onClick={() => void homeResources.actions.scanDeviceMusic()}
        >
            {actionState.scanningDevice ? t('options.scanning') : t('localMusic.scanDeviceMusic')}
        </ListButton>
    ) : null;

    // 「全部歌曲」已经是最前面的页签，不再重复摆一张卡。
    const localCards = useMemo(() => (local.activeSection.key === 'folders'
        ? local.activeSection.cards.filter(card => card.id !== LOCAL_ALL_SONGS_ID).map(folderCard)
        : local.activeSection.cards), [local.activeSection]);
    const allSongsGroup = local.sections.find(section => section.key === 'folders')?.groups.find(candidate => candidate.id === LOCAL_ALL_SONGS_ID);

    let section: HomeSection;
    if (group === 'folia') {
        section = {
            title: t('home.foliaTitle'),
            cards: folia.cards,
            kind: 'collection',
            isLoading: false,
            emptyText: t('home.foliaEmpty'),
            onOpen: card => {
                const target = folia.groups[folia.cards.indexOf(card)];
                if (target) homeResources.actions.openLocalGroup(target, onOpenGridView);
            },
            tabs: [],
            onSelectTab: () => {},
            actions: (
                <>
                    <ListButton name="new-playlist" primary icon={<ListPlus size={17} />} onClick={() => openFoliaPlaylistDialog('create')}>{t('localMusic.createPlaylist')}</ListButton>
                    {importPlaylist}
                </>
            ),
        };
    } else if (group === 'local') {
        section = {
            title: t('libraryList.local'),
            cards: localCards,
            kind: local.activeSection.key === 'artists' ? 'artist' : local.activeSection.key === 'folders' ? 'folder' : 'collection',
            isLoading: false,
            emptyText: localSongs.length === 0 ? t('localMusic.noLocalMusic') : local.activeSection.emptyMessage,
            onOpen: openLocal,
            tabs: [
                ...(allSongsGroup ? [{ key: 'all-songs', label: t('localMusic.allSongs'), active: false }] : []),
                ...local.sections.map(candidate => ({ key: candidate.key, label: candidate.label, active: candidate.key === local.activeSection.key })),
            ],
            onSelectTab: key => {
                if (key === 'all-songs') {
                    if (allSongsGroup) homeResources.actions.openLocalGroup(allSongsGroup, onOpenGridView);
                    return;
                }
                const target = local.sections.find(candidate => candidate.key === key);
                if (target) setLocalMusicState(previous => ({ ...previous, activeRow: target.row }));
            },
            actions: (
                <>
                    {importFolder}
                    {scanDevice}
                    <ListButton
                        name="refresh-folders"
                        icon={<RefreshCw size={16} className={actionState.refreshingFolders ? 'animate-spin' : ''} />}
                        title={t('options.refresh')}
                        disabled={importBusy || localSongs.length === 0}
                        onClick={() => void homeResources.actions.refreshFolders()}
                    />
                </>
            ),
        };
    } else {
        section = {
            title: onlineGroup?.label ?? online.providerLabel,
            cards: filterDirectoryByVisibility(onlineList.items, hiddenIds, 'browse'),
            kind: 'collection',
            isLoading: onlineList.isLoading,
            emptyText: onlineList.isLoading ? t('playlist.loading') : onlineList.emptyMessage,
            onOpen: card => void homeResources.actions.openOnlineCard(card, online.providerId, onOpenGridView),
            tabs: (onlineGroup?.tabs ?? []).map(candidate => ({
                key: candidate.key,
                label: candidate.label,
                active: candidate.key === tab,
                disabledReason: candidate.disabledReason,
            })),
            onSelectTab: key => { selectTab(key as LibraryHomeTabKey); },
            actions: null,
        };
    }

    const normalizedQuery = query.trim().toLowerCase();
    const shown = useMemo(
        () => (normalizedQuery ? section.cards.filter(card => matches(card, normalizedQuery)) : section.cards),
        [normalizedQuery, section.cards],
    );

    const isNavidrome = group === 'navidrome';
    useLibraryHomeListRegistration({
        enabled: !isNavidrome,
        getState: () => ({
            tab,
            directoryKey,
            hiddenScope,
            sections: group === 'local' ? local.sections.map(candidate => ({ id: candidate.key, label: candidate.label, active: candidate.key === local.activeSection.key })) : [],
            items: [...section.cards],
            isLoading: section.isLoading,
            actions: [],
            batchSelectionType: null,
        }),
        setSection: key => {
            const target = group === 'local' ? local.sections.find(candidate => candidate.key === key) : undefined;
            if (!target) return false;
            setLocalMusicState(previous => ({ ...previous, activeRow: target.row }));
            return true;
        },
        runAction: () => false,
        importPlaylistFile: async file => (await homeResources.actions.importPlaylistFile(file)).ok,
    });
    useLocalDirectoryTrees(homeResources.localDirectoryTrees, localSongs);

    const isOnline = group === 'online';
    const accountView = online.accountView;
    const trackCountLabel = (count: number) => t('libraryList.trackCount', { n: count.toLocaleString() });

    return (
        <div
            data-library-home="list"
            data-ponder-page-scope="none"
            inert={!isInteractive || undefined}
            className={`fixed right-0 top-0 flex flex-col overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            <input
                ref={playlistFileRef}
                type="file"
                accept=".m3u,.m3u8,.json,audio/x-mpegurl,application/vnd.apple.mpegurl,application/json"
                className="hidden"
                onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void homeResources.actions.importPlaylistFile(file);
                }}
            />
            {isNavidrome ? (
                <ListNavidrome {...props} query={query} onQueryChange={setQuery} trackCountLabel={trackCountLabel} />
            ) : (
                <>
                    <HomeHeader
                        onBack={props.onBack}
                        title={section.title}
                        tabs={noOnlineSources && isOnline ? [] : section.tabs}
                        onSelectTab={section.onSelectTab}
                        actions={section.actions}
                        filter={tab === 'explore' ? null : <ListFilterInput value={query} onChange={setQuery} />}
                    />
                    <div className="custom-scrollbar list-scroll min-h-0 flex-1 overflow-y-auto">
                        {isOnline && noOnlineSources ? (
                            <Placeholder text={t('libraryList.noSources')}>
                                <ListButton primary onClick={() => openSettings('options', 'sources', null, 'sourceList')}>{t('libraryList.openSources')}</ListButton>
                            </Placeholder>
                        ) : isOnline && tab === 'explore' && online.canUseExplore ? (
                            <ExploreSurface
                                key={`${online.providerId}:${online.user?.id ?? ''}`}
                                providerId={online.providerId}
                                accountId={String(online.user?.id ?? '')}
                                scope={`${online.user?.id ?? ''}:${i18n.language}`}
                                onPlaySong={(song, queue) => onPlaySong(song, queue, false)}
                                onOpenCollection={collection => onOpenGridView(createOnlineGridViewCollection(collection, online.providerId))}
                            />
                        ) : isOnline && accountView === 'guest' ? (
                            <div className="flex h-full"><HomeLoginPanel account={account} /></div>
                        ) : isOnline && accountView === 'accountless' ? (
                            <Placeholder text={t('libraryTui.accountless', { provider: online.providerLabel })} />
                        ) : shown.length === 0 ? (
                            <Placeholder text={normalizedQuery ? t('home.gridSearchNoResults') : isOnline && accountView === 'resolving' ? t('playlist.loading') : section.emptyText}>
                                {group === 'local' && localSongs.length === 0 ? (
                                    <>
                                        <span className="flex flex-wrap justify-center gap-2">{importFolder}{scanDevice}</span>
                                        <p className="max-w-md text-center text-[12px] leading-5 opacity-55">{t(IS_ANDROID_WEBVIEW ? 'libraryList.nasHintAndroid' : 'libraryList.nasHint')}</p>
                                    </>
                                ) : null}
                            </Placeholder>
                        ) : (
                            <ListCardGrid cards={shown} kind={section.kind} trackCountLabel={trackCountLabel} onOpen={section.onOpen} />
                        )}
                    </div>
                </>
            )}
        </div>
    );
};

const HomeHeader: React.FC<{ title: string; tabs: ListTab[]; onSelectTab: (key: string) => void; actions: React.ReactNode; filter: React.ReactNode; onBack?: () => void }> = ({ title, tabs, onSelectTab, actions, filter, onBack }) => (
    <header className="shrink-0 px-5 pb-4 max-sm:px-4">
        <div className="flex items-center gap-1">
            {onBack && <BackButton onBack={onBack} />}
            <h1 className="min-w-0 flex-1 truncate text-[26px] font-bold leading-tight" data-list-title>{title}</h1>
        </div>
        <div className="mt-3 flex items-center gap-2 max-sm:flex-wrap max-sm:gap-y-2">
            {tabs.length > 0 && <ListTabs tabs={tabs} label={title} onSelect={onSelectTab} />}
            {actions}
            <span className="min-w-2 flex-1 max-sm:hidden" />
            {filter}
        </div>
    </header>
);

/** 手机：资料库里点进来的一页，左上角退回目录。 */
const BackButton: React.FC<{ onBack: () => void }> = ({ onBack }) => {
    const { t } = useTranslation();
    return (
        <button type="button" onClick={onBack} aria-label={t('libraryList.phoneLibrary')} data-list-back className="phone-pressable -ml-2 grid h-10 w-10 shrink-0 place-items-center rounded-full">
            <ChevronLeft size={26} />
        </button>
    );
};

const Placeholder: React.FC<{ text: string; children?: React.ReactNode }> = ({ text, children }) => (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-4 px-6 text-center" data-list-placeholder>
        <ListMusic size={34} className="opacity-25" aria-hidden />
        <p className="text-[14px] opacity-60">{text}</p>
        {children}
    </div>
);

/** Navidrome 单独一块：它的概览资源只在显示时读。 */
const ListNavidrome: React.FC<LibraryHomeSurfaceProps & { query: string; onQueryChange: (value: string) => void; trackCountLabel: (count: number) => string }> = ({
    homeResources, onOpenGridView, query, onQueryChange, trackCountLabel,
}) => {
    const { t } = useTranslation();
    const navidrome = useLibraryHomeNavidrome(homeResources.navidromeOverview);
    const { hiddenIds } = useHiddenCollections('navidrome');
    useLibraryHomeListRegistration({
        enabled: Boolean(navidrome.config),
        getState: () => ({
            tab: 'navidrome',
            directoryKey: `navidrome:${navidrome.section}`,
            hiddenScope: 'navidrome',
            sections: navidrome.sections.map(entry => ({ id: entry.key, label: entry.label, active: entry.active })),
            items: navidrome.items,
            isLoading: navidrome.isLoading,
            actions: navidrome.actions.map(action => ({ id: action.id, label: t(action.labelKey), disabled: action.disabled })),
            batchSelectionType: null,
        }),
        setSection: id => {
            if (!isNavidromeHomeSection(id)) return false;
            navidrome.setSection(id);
            return true;
        },
        runAction: () => {
            void navidrome.refresh();
            return true;
        },
    });
    const normalizedQuery = query.trim().toLowerCase();
    const cards = filterDirectoryByVisibility(navidrome.items, hiddenIds, 'browse')
        .filter(card => !normalizedQuery || matches(card, normalizedQuery));
    if (!navidrome.config) {
        return (
            <Placeholder text={t('navidrome.notConfigured')}>
                <ListButton primary onClick={() => openSettings('options', 'integration')}>{t('navidrome.settings')}</ListButton>
            </Placeholder>
        );
    }
    return (
        <>
            <HomeHeader
                title={t('search.sourceNavidrome')}
                tabs={navidrome.sections.map(entry => ({ key: entry.key, label: entry.label, active: entry.active }))}
                onSelectTab={key => { if (isNavidromeHomeSection(key)) navidrome.setSection(key); }}
                actions={(
                    <ListButton
                        name="refresh-navidrome"
                        icon={<RefreshCw size={16} className={navidrome.isLoading ? 'animate-spin' : ''} />}
                        title={t('options.refresh')}
                        disabled={navidrome.isLoading}
                        onClick={() => void navidrome.refresh()}
                    />
                )}
                filter={<ListFilterInput value={query} onChange={onQueryChange} />}
            />
            <div className="custom-scrollbar list-scroll min-h-0 flex-1 overflow-y-auto">
                {cards.length === 0 ? (
                    <Placeholder text={normalizedQuery ? t('home.gridSearchNoResults') : navidrome.isLoading ? t('playlist.loading') : navidrome.emptyMessage} />
                ) : (
                    <ListCardGrid
                        cards={cards}
                        kind={navidrome.section === 'artists' ? 'artist' : 'collection'}
                        trackCountLabel={trackCountLabel}
                        onOpen={card => homeResources.actions.openNavidromeCard(card, resolveNavidromeCollectionType(navidrome.section, card.id), onOpenGridView)}
                    />
                )}
            </div>
        </>
    );
};

/**
 * 手机的首页这一层：按页签画主页、搜索、资料库（目录，或目录点进去的那一页）。换页签按底栏顺序整条横滑，资料库里进出一层左右滑。
 * 返回键：先关登录窗口，再退出资料库里的那一页、收起主页打开的推荐，再回到主页；在主页上没人接，交给宿主（再按一次退出）。
 * 别的弹窗、设置、搜索结果、打开着的集合开着时不管，它们自己接。
 */
const ListPhoneHome: React.FC<LibraryHomeSurfaceProps> = (props) => {
    const reduced = useReducedMotionFor('uiMicroMotion');
    const phoneTab = useListShellStore(state => state.phoneTab);
    const libraryAt = useListShellStore(state => state.libraryAt);
    const view = useListShellStore(state => state.view);
    const settingsOpen = useSettingsModalStore(state => state.settingsModalState.isOpen);
    const backToIndex = () => useListShellStore.getState().setLibraryAt('index');

    // 将「设置」与「主页 / 搜索 / 资料库」同步在同一底栏标签层级：
    // 无论从底栏、播放页调校还是命令面板打开/关闭设置，四页签状态始终一致。
    useEffect(() => {
        const shell = useListShellStore.getState();
        if (settingsOpen && shell.phoneTab !== 'settings') {
            shell.setPhoneTab('settings');
        } else if (!settingsOpen && shell.phoneTab === 'settings') {
            shell.setPhoneTab('home');
        }
    }, [settingsOpen]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            // 仅在首页视图生效，避免全屏视觉播放页下被保活的首页误消费返回键。
            if (useAppViewStore.getState().view !== 'home') return;
            // 登录窗口自己不接返回键：这里替它关上（不然返回键会换掉它底下的页签）。
            if (useLoginWindowStore.getState().isOpen) {
                closeLoginWindow();
                event.preventDefault();
                return;
            }
            const shell = useListShellStore.getState();
            const dock = usePhoneDockStore.getState();
            const collectionActiveOnThisTab = dock.collectionOwnerTab === shell.phoneTab && (Boolean(shell.openCollection) || Boolean(dock.suiteCollectionPop));
            if (collectionActiveOnThisTab || useSearchNavigationStore.getState().isSearchOpen) return;
            if (useSettingsModalStore.getState().settingsModalState.isOpen) return;
            // 别的弹窗开着：返回键是它的，不在它底下换页。
            if (document.querySelector('[aria-modal="true"]')) return;
            if (shell.phoneTab === 'home' && shell.homeMix) shell.setHomeMix(null);
            else if (shell.phoneTab === 'library' && shell.libraryAt === 'page') shell.setLibraryAt('index');
            else if (shell.phoneTab !== 'home') shell.setPhoneTab('home');
            else return;
            event.preventDefault();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const libraryPage = libraryAt === 'index' ? 'index' : view;
    // 四个页签排成一条横带（主页 · 搜索 · 资料库 · 设置，usePhoneDockStore 的 PHONE_TAB_ORDER），换页签整条带子平移：
    // 每页的 translate 是「它的序号 − 当前页序号」个整页宽，用同一条 CSS 过渡（合成线程上跑，不在动画里重排）。
    // 设置是另开的整页（SettingsModal），它自己按同一套序号滑进滑出。
    // 点「设置」时设置整页还没建好（它是延后渲染的）：横带先停在原地，等它挂上再和它一起滑（同一次提交），
    // 免得前几页先走、设置半路才冒出来。万一它一直没来（不该发生），最多等 450ms 照常滑。
    const settingsPageMounted = usePhoneDockStore(state => state.settingsPageMounted);
    const [settingsWaitExpired, setSettingsWaitExpired] = useState(false);
    const waitsForSettings = phoneTab === 'settings' && !settingsPageMounted && !settingsWaitExpired;
    useEffect(() => {
        if (phoneTab !== 'settings') {
            setSettingsWaitExpired(false);
            return undefined;
        }
        if (settingsPageMounted) return undefined;
        const timer = window.setTimeout(() => setSettingsWaitExpired(true), 450);
        return () => window.clearTimeout(timer);
    }, [phoneTab, settingsPageMounted]);
    const lastIndexRef = useRef(phoneTabIndex(phoneTab));
    const activeIndex = waitsForSettings ? lastIndexRef.current : phoneTabIndex(phoneTab);
    // 换页签时带子走过的那一段：起点到终点之间的页都得画出来（主页点资料库，中途要看得见搜索）；落定后只留当前页。
    // 动画没走完又换了页签：那一段并进来，直到最后一次换页走完。
    const [passing, setPassing] = useState<{ low: number; high: number } | null>(null);
    useLayoutEffect(() => {
        const from = lastIndexRef.current;
        lastIndexRef.current = activeIndex;
        if (from === activeIndex) return undefined;
        if (reduced) {
            setPassing(null);
            return undefined;
        }
        setPassing(range => ({
            low: Math.min(range?.low ?? from, from, activeIndex),
            high: Math.max(range?.high ?? from, from, activeIndex),
        }));
        const timer = window.setTimeout(() => setPassing(null), PHONE_TAB_SLIDE_MS + 80);
        return () => window.clearTimeout(timer);
    }, [activeIndex, reduced]);
    const isPageVisible = (index: number): boolean => isPhoneStripPageShown(index, activeIndex, passing);
    // 横带停在哪、正走过哪一段，交给画在横带外面、要跟着一起平移的东西（布拉维晶格的墙，在宿主的 stage 里）。
    useLayoutEffect(() => {
        usePhoneDockStore.getState().setStrip(activeIndex, passing);
    }, [activeIndex, passing]);
    // 去过的页签都留着（只是藏起来）：回来时还停在原来滚到的地方。主页、搜索与列表的资料库目录在空闲时先建好，
    // 换页签时带子经过它们不用在动画里现建整页（手机上那一下最卡）；网格 / 布拉维晶格的资料库重，仍等第一次去才建。
    const [visited, setVisited] = useState<readonly PhoneTab[]>(() => [phoneTab]);
    useEffect(() => {
        setVisited(tabs => (tabs.includes(phoneTab) ? tabs : [...tabs, phoneTab]));
    }, [phoneTab]);
    const hasLibraryOverride = Boolean(props.phoneLibraryOverride);
    useEffect(() => {
        const warm = (): void => setVisited(tabs => {
            const wanted: PhoneTab[] = hasLibraryOverride ? ['home', 'search'] : ['home', 'search', 'library'];
            const missing = wanted.filter(tab => !tabs.includes(tab));
            return missing.length === 0 ? tabs : [...tabs, ...missing];
        });
        const idle = window.requestIdleCallback;
        let idleHandle = 0;
        const timer = window.setTimeout(() => {
            if (typeof idle === 'function') idleHandle = idle(warm, { timeout: 2000 });
            else warm();
        }, 1200);
        return () => {
            window.clearTimeout(timer);
            if (idleHandle) window.cancelIdleCallback?.(idleHandle);
        };
    }, [hasLibraryOverride]);
    return (
        <>
            {(['home', 'search', 'library'] as const).filter((tab, index) => visited.includes(tab) || isPageVisible(index)).map(tab => {
                const index = phoneTabIndex(tab);
                const active = index === activeIndex && tab === phoneTab;
                return (
                <div
                    key={tab}
                    className="fixed inset-0"
                    // 布拉维晶格的墙画在这一层下面的 stage 里：资料库页签整层让点击穿下去（页签栏与迷你播放条在 stage 之上，不受影响）。
                    style={{
                        translate: phoneTabPageTranslate(index, activeIndex),
                        transition: phoneTabSlideTransition(reduced),
                        visibility: isPageVisible(index) ? 'visible' : 'hidden',
                        pointerEvents: active && !(tab === 'library' && props.phoneLibraryOverride && props.phoneLibraryPassThrough) ? undefined : 'none',
                        zIndex: active ? 1 : 0,
                    }}
                    inert={!active || undefined}
                    aria-hidden={!active || undefined}
                    data-list-phone-page={tab}
                >
                    {tab === 'home' && <PhoneHome {...props} isInteractive={props.isInteractive && active} />}
                    {tab === 'search' && <PhoneSearch {...props} isInteractive={props.isInteractive && active} />}
                    {tab === 'library' && (
                        props.phoneLibraryOverride ? (
                            <div className={`fixed inset-0 overflow-hidden${props.phoneLibraryPassThrough ? ' pointer-events-none' : ''}`} data-phone-suite-library>
                                {props.phoneLibraryOverride}
                            </div>
                        ) : (
                            <AnimatePresence initial={false} custom={libraryPage === 'index' ? -1 : 1}>
                                <motion.div
                                    key={libraryPage}
                                    custom={libraryPage === 'index' ? -1 : 1}
                                    variants={sharedAxisX(reduced)}
                                    initial="initial"
                                    animate="animate"
                                    exit="exit"
                                    className="fixed inset-0"
                                >
                                    {libraryPage === 'index' && <PhoneLibrary {...props} isInteractive={props.isInteractive && tab === phoneTab} />}
                                    {libraryPage === 'mine' && <ListMine {...props} isInteractive={props.isInteractive && tab === phoneTab} phone onBack={backToIndex} />}
                                    {libraryPage === 'browse' && <ListBrowse {...props} isInteractive={props.isInteractive && tab === phoneTab} onBack={backToIndex} />}
                                </motion.div>
                            </AnimatePresence>
                        )
                    )}
                </div>
                );
            })}
            {/* 第一次点开「资料库」页签时问一次用哪种界面（默认列表）。 */}
            <PhoneLibrarySuitePrompt />
        </>
    );
};

/** 首页这一层：「我的音乐」总表，或者侧栏选中的那个来源；手机上换成按页签的那一套（ListPhoneHome）。 */
const ListHome: React.FC<LibraryHomeSurfaceProps> = (props) => {
    // 总表在这一层读：换到哪一页（主页的推荐、资料库的歌曲）都在读。
    useUnifiedLibraryDriver(props);
    const phone = useListPhone();
    // 侧栏（舞台）读这一份；首页卸载时拿走。仅 props 引用变化时同步。
    useEffect(() => {
        useListShellStore.getState().setHome(props);
    }, [props]);
    useEffect(() => () => useListShellStore.getState().setHome(null), []);

    // 别处（命令面板、模组）切了首页的页签：那一页在「浏览」这一面。
    useEffect(() => useSearchNavigationStore.subscribe((state, previous) => {
        // 只换「画哪一面」，不切手机的页签：手机上是点资料库里的某一处才切过去（那里自己调 setView）。
        if (state.homeViewTab !== previous.homeViewTab) useListShellStore.setState({ view: 'browse' });
    }), []);
    const view = useListShellStore(state => state.view);
    if (phone) return <ListPhoneHome {...props} />;
    return view === 'mine' ? <ListMine {...props} /> : <ListBrowse {...props} />;
};

export default ListHome;
