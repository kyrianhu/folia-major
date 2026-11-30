import React from 'react';
import type { LibrarySuiteManifest } from '../../core/suite/suite.contract';

// src/library/suites/list/entry.ts
// 列表 suite：固定侧栏加歌曲表格，底部是停靠的播放条（manifest 的 playerBar）。实现首页、集合、歌手三个 surface，
// 账户回退到网格（登录本来就在共用的登录窗口里）。侧栏是常驻舞台，见 ListStage。

const ListHome = React.lazy(() => import('./ListHome'));
const ListCollectionView = React.lazy(() => import('./ListCollectionView'));
const ListArtistView = React.lazy(() => import('./ListArtistView'));
const ListStage = React.lazy(() => import('./ListStage'));

const list: LibrarySuiteManifest = {
    id: 'list',
    labelKey: 'libraryList.suiteName',
    playerBar: 'docked',
    stage: ListStage,
    surfaces: {
        home: {
            component: ListHome,
            actions: ['home-import-folder', 'home-refresh-folders', 'home-import-playlist', 'home-refresh-navidrome', 'explore-collect', 'explore-save-to-playlist'],
        },
        collection: {
            component: ListCollectionView,
            actions: [
                'play', 'enqueue', 'play-scope', 'shuffle-scope', 'enqueue-scope', 'save-to-playlist', 'filter', 'sort', 'reload', 'resume-sync',
                'remove-entry', 'subscribe', 'rename', 'delete-collection', 'resync-folder', 'resync-all-folders', 'reorder-playlist',
                'export-playlist', 'save-to-folia', 'refresh-from-origin', 'edit-entity', 'set-cover', 'organize-song-info', 'match-song',
                'daily-date', 'open-album', 'open-artist',
            ],
        },
        artist: {
            component: ListArtistView,
            actions: ['play', 'enqueue', 'play-scope', 'shuffle-scope', 'filter', 'reload', 'resume-sync', 'edit-entity', 'open-album', 'open-artist', 'open-all-songs'],
        },
    },
};

export default list;
