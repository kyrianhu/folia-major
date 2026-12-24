import React, { useEffect } from 'react';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import { useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import ListForYou from './forYou/ListForYou';
import ListBrowse from './home/ListBrowse';
import { useListShellStore } from './listShellStore';
import ListMine from './mine/ListMine';
import { useUnifiedLibraryDriver } from './mine/useMineData';
import './list.css';

// src/library/suites/list/ListHome.tsx
// 首页这一层：「主页」（推荐）、「我的音乐」总表，或者侧栏选中的那个来源。侧栏画在舞台里，这里把首页的数据交给它（listShellStore）。

const ListHome: React.FC<LibraryHomeSurfaceProps> = (props) => {
    // 侧栏（舞台）读这一份；首页卸载时拿走。
    useEffect(() => {
        useListShellStore.getState().setHome(props);
    });
    useEffect(() => () => useListShellStore.getState().setHome(null), []);

    // 别处（命令面板、模组）切了首页的页签：那一页在「浏览」这一面。
    useEffect(() => useSearchNavigationStore.subscribe((state, previous) => {
        if (state.homeViewTab !== previous.homeViewTab) useListShellStore.getState().setView('browse');
    }), []);
    // 总表在哪一页都读：主页的推荐、我的音乐都从它来。
    useUnifiedLibraryDriver(props);
    const view = useListShellStore(state => state.view);
    if (view === 'home') return <ListForYou {...props} />;
    return view === 'mine' ? <ListMine {...props} /> : <ListBrowse {...props} />;
};

export default ListHome;
