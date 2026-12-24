import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileUp, FolderPlus, ListPlus, Loader2, RefreshCw } from 'lucide-react';
import type { LocalLibraryGroup } from '../../../../types';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import type { LibraryHomeCard, LibraryHomeTabKey } from '../../../core/home/homeModel.contract';
import { filterDirectoryByVisibility } from '../../../core/directory/directoryVisibility';
import { useHiddenCollections } from '../../../core/collection/useHiddenCollections';
import { useLibraryHomeSources } from '../../../core/home/useLibraryHomeSources';
import { useLibraryHomeOnline } from '../../../core/home/online/useLibraryHomeOnline';
import { useLibraryHomeActions } from '../../../core/home/useLibraryHomeActions';
import { useLibraryHomeFolia } from '../../../core/home/useLibraryHomeFolia';
import { useLibraryHomeLocal, useLocalDirectoryTrees } from '../../../core/home/useLibraryHomeLocal';
import { useLibraryHomeDirectory } from '../../../core/home/useLibraryHomeDirectory';
import { useLibraryHomeListRegistration, useLibraryHomeTabsRegistration } from '../../../core/home/useLibraryHomeSurfaceRegistration';
import { LOCAL_ALL_SONGS_ID } from '../../../core/home/localHomeModel';
import { createOnlineGridViewCollection } from '../../../../components/app/home/gridViewCollectionAdapters';
import ExploreSurface from '../../../../components/app/home/explore/ExploreSurface';
import HomeLoginPanel from '../../../../components/login/HomeLoginPanel';
import { openFoliaPlaylistDialog } from '../../../../components/folia-playlists/foliaPlaylistDialogStore';
import { openSettings } from '../../../../stores/useSettingsModalStore';
import ListCardGrid from '../ListCardGrid';
import ListFilterInput from '../ListFilterInput';
import { LIST_TITLEBAR_GUTTER, ListButton, type ListTab } from '../ListPageHeader';
import { LIST_CONTENT_STYLE } from '../listLayout';
import { HomeHeader, Placeholder, cardMatches } from './HomeFrame';
import ListNavidrome from './ListNavidrome';

// src/library/suites/list/home/ListBrowse.tsx
// 首页的「浏览」：侧栏选中的那一块（某个平台的歌单 / 推荐 / 探索 / 专辑，Folia 歌单，本地曲库，Navidrome）。
// 数据、页签、动作都来自 Library Core。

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

const ListBrowse: React.FC<LibraryHomeSurfaceProps> = (props) => {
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
                const target = folia.groups.at(folia.cards.indexOf(card));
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
        () => (normalizedQuery ? section.cards.filter(card => cardMatches(card, normalizedQuery)) : section.cards),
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
                                        {importFolder}
                                        <p className="max-w-md text-center text-[12px] leading-5 opacity-55">{t('libraryList.nasHint')}</p>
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

export default ListBrowse;
