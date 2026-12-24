import { create } from 'zustand';
import type { LibraryCollectionDescriptor } from '../../core/collection/collection.contract';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import { getStoredString, setStoredString } from '../../../stores/storagePrimitives';

// src/library/suites/list/listShellStore.ts
// 列表界面内部的接线：侧栏画在常驻舞台（stage）里，它要的首页数据只有首页 surface 拿得到。首页把自己的 props 放进来，
// 侧栏读它；集合 / 歌手 surface 把「退回首页」放进来，侧栏在集合里换位置时先退到首页再打开新的。
// 只在这套 suite 里用；存下来的只有侧栏里哪几行展开着。

export type ListHomeView = 'home' | 'mine' | 'browse';

type ListShellState = {
    home: LibraryHomeSurfaceProps | null;
    /** 打开着集合时，跳回首页（整个关掉导航栈）；在首页时为 null。 */
    popToHome: (() => void) | null;
    /** 打开着的集合（侧栏据它高亮）；在首页时为 null。 */
    openCollection: LibraryCollectionDescriptor | null;
    /** 退回首页之后要打开的集合：弹栈走浏览器历史，是异步的，等首页重新可交互再打开。 */
    pendingCollection: LibraryCollectionDescriptor | null;
    /** 首页这一层画什么：home 是「主页」（推荐），mine 是「我的音乐」总表，browse 是侧栏选中的那个来源。 */
    view: ListHomeView;
    setView: (view: ListHomeView) => void;
    /** 主页上打开着的那份推荐歌单（id）；没打开时为 null。 */
    openMix: string | null;
    setOpenMix: (id: string | null) => void;
    /**
     * 侧栏要回首页时从集合里退出来：退栈是浏览器后退，落地时宿主照那一格历史恢复搜索页（集合是从搜索结果里打开的就会）。
     * 侧栏的去处都不要搜索页，退到首页后舞台再把它收起。
     */
    hideSearchAfterPop: boolean;
    setHideSearchAfterPop: (hide: boolean) => void;
    /** 侧栏里展开过、收起过的行（平台 id，Folia 歌单是 `folia:`）；没动过的按默认。 */
    expandedProviders: Readonly<Partial<Record<string, boolean>>>;
    setHome: (home: LibraryHomeSurfaceProps | null) => void;
    enterLayer: (collection: LibraryCollectionDescriptor, popToHome: () => void) => void;
    leaveLayer: (popToHome: () => void) => void;
    setPendingCollection: (collection: LibraryCollectionDescriptor | null) => void;
    toggleProvider: (providerId: string, expanded: boolean) => void;
};

const EXPANDED_KEY = 'folia_list_sidebar_expanded';

const readExpanded = (): Record<string, boolean> => {
    try {
        const parsed: unknown = JSON.parse(getStoredString(EXPANDED_KEY, '{}'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
    } catch {
        return {};
    }
};

export const useListShellStore = create<ListShellState>(set => ({
    home: null,
    popToHome: null,
    openCollection: null,
    pendingCollection: null,
    expandedProviders: readExpanded(),
    view: 'home',
    setView: view => set({ view, openMix: null }),
    openMix: null,
    setOpenMix: openMix => set({ openMix }),
    hideSearchAfterPop: false,
    setHideSearchAfterPop: hideSearchAfterPop => set({ hideSearchAfterPop }),
    setHome: home => set({ home }),
    enterLayer: (collection, popToHome) => set({ openCollection: collection, popToHome }),
    // 嵌套的两层互相顶替时，旧的一层后卸载：只清自己放的。
    leaveLayer: popToHome => set(state => (state.popToHome === popToHome ? { openCollection: null, popToHome: null } : {})),
    setPendingCollection: pendingCollection => set({ pendingCollection }),
    toggleProvider: (providerId, expanded) => set(state => {
        const expandedProviders = { ...state.expandedProviders, [providerId]: expanded };
        setStoredString(EXPANDED_KEY, JSON.stringify(expandedProviders));
        return { expandedProviders };
    }),
}));

/** 从侧栏打开一个集合：在首页直接打开；在别的集合里先退回首页，退到了再打开（不在旧集合上再叠一层）。 */
export const openFromSidebar = (collection: LibraryCollectionDescriptor): void => {
    const { home, popToHome, setPendingCollection, setHideSearchAfterPop } = useListShellStore.getState();
    if (popToHome) {
        setPendingCollection(collection);
        setHideSearchAfterPop(true);
        popToHome();
        return;
    }
    home?.onOpenGridView(collection);
};

/** 侧栏切到首页的某一页：在集合里先退回首页。 */
export const leaveToHome = (): void => {
    const { popToHome, setPendingCollection, setHideSearchAfterPop } = useListShellStore.getState();
    setPendingCollection(null);
    if (!popToHome) return;
    setHideSearchAfterPop(true);
    popToHome();
};
