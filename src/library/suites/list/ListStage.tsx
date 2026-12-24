import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Settings } from 'lucide-react';
import type { LibrarySuiteStageProps } from '../../core/suite/suite.contract';
import { settingsTokens } from '../../../components/modal/settings/kit/kitTheme';
import { installListeningRecorder } from '../../../services/listening/listeningRecorder';
import { useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import { openSettings } from '../../../stores/useSettingsModalStore';
import { LIST_RAIL_COMPACT_WIDTH, LIST_RAIL_WIDTH, useListRailCompact, useListRailVariable } from './listLayout';
import { Row, Sidebar } from './ListSidebar';
import ListSidebarSearch from './ListSidebarSearch';
import { useListShellStore } from './listShellStore';
import './list.css';

// src/library/suites/list/ListStage.tsx
// 列表界面的常驻舞台：左边的侧栏（内容在 ListSidebar），最下面是设置。首页、集合、歌手页换来换去，它不重挂。
// 收听记录（主页的推荐从这里算）也挂在这里：舞台常驻，换页不断。

const ListStage: React.FC<LibrarySuiteStageProps> = ({ theme, isDaylight, navigation, reportPlayerOcclusion }) => {
    const { t } = useTranslation();
    const home = useListShellStore(state => state.home);
    const pending = useListShellStore(state => state.pendingCollection);
    const compact = useListRailCompact();
    const width = compact ? LIST_RAIL_COMPACT_WIDTH : LIST_RAIL_WIDTH;
    useListRailVariable(width);

    // 列表界面是实色的，完全盖住播放页：下面的歌词动画不必再跑。
    useEffect(() => reportPlayerOcclusion(true), [reportPlayerOcclusion]);

    useEffect(() => installListeningRecorder(), []);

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
                    <ListSidebarSearch home={home} compact={compact} />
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
