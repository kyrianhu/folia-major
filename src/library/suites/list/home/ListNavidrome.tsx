import React from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { filterDirectoryByVisibility } from '../../../core/directory/directoryVisibility';
import { useHiddenCollections } from '../../../core/collection/useHiddenCollections';
import { useLibraryHomeNavidrome } from '../../../core/home/navidrome/useLibraryHomeNavidrome';
import { isNavidromeHomeSection, resolveNavidromeCollectionType } from '../../../core/home/navidrome/navidromeHomeModel';
import { useLibraryHomeListRegistration } from '../../../core/home/useLibraryHomeSurfaceRegistration';
import { openSettings } from '../../../../stores/useSettingsModalStore';
import ListCardGrid from '../ListCardGrid';
import ListFilterInput from '../ListFilterInput';
import { ListButton } from '../ListPageHeader';
import { HomeHeader, Placeholder, cardMatches } from './HomeFrame';

// src/library/suites/list/home/ListNavidrome.tsx
// 首页的音乐服务器（Navidrome）。单独一块：它的概览资源只在显示时读。

type ListNavidromeProps = Pick<LibraryHomeSurfaceProps, 'homeResources' | 'onOpenGridView'> & {
    query: string;
    onQueryChange: (value: string) => void;
    trackCountLabel: (count: number) => string;
};

const ListNavidrome: React.FC<ListNavidromeProps> = ({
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
        .filter(card => !normalizedQuery || cardMatches(card, normalizedQuery));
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

export default ListNavidrome;
