import React from 'react';
import { useTranslation } from 'react-i18next';
import { refreshUnifiedLibrary } from '../../../../services/unifiedLibrary/unifiedLibrary';
import { useOnlineProviderAccountStore } from '../../../../stores/useOnlineProviderAccountStore';
import { useUnifiedLibrarySettingsStore } from '../../../../stores/useUnifiedLibrarySettingsStore';
import { ListButton } from '../ListPageHeader';
import { useSignedInKey } from './useMineData';

// src/library/suites/list/mine/NoSongsNote.tsx
// 总表一首歌都没有时写的话：没登录就说登录；登录了、喜欢的歌是空的、自建歌单里却有歌，就给一个按钮把自建歌单也收进来。

const NoSongsNote: React.FC = () => {
    const { t } = useTranslation();
    const signedIn = useSignedInKey();
    const scope = useUnifiedLibrarySettingsStore(state => state.scope);
    const hasOwnPlaylists = useOnlineProviderAccountStore(state => Object.values(state.accounts).some(account => (
        account.status === 'authenticated'
        && account.collections.some(list => list.type === 'playlist' && list.isOwned === true && list.isLiked !== true && (list.trackCount ?? 0) > 0)
    )));
    if (!signedIn) return <>{t('libraryList.mineEmpty')}</>;
    if (scope !== 'liked' || !hasOwnPlaylists) return <>{t('libraryList.mineNoSongs')}</>;
    const includeOwned = () => {
        useUnifiedLibrarySettingsStore.getState().setScope('owned');
        void refreshUnifiedLibrary(true);
    };
    return (
        <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {t('libraryList.mineOnlyPlaylists')}
            <ListButton name="include-own-playlists" onClick={includeOwned}>{t('libraryList.mineIncludePlaylists')}</ListButton>
        </span>
    );
};

export default NoSongsNote;
