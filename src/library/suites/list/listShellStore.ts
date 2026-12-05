import { create } from 'zustand';
import type { LibraryCollectionDescriptor } from '../../core/collection/collection.contract';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import { usePhoneDockStore } from '../../../stores/usePhoneDockStore';

// src/library/suites/list/listShellStore.ts
// 列表界面内部的接线：侧栏画在常驻舞台（stage）里，它要的首页数据只有首页 surface 拿得到。首页把自己的 props 放进来，
// 侧栏读它；集合 / 歌手 surface 把「退回首页」放进来，侧栏在集合里换位置时先退到首页再打开新的。
// 只在这套 suite 里用，不持久化。

export type PhoneTab = 'home' | 'search' | 'library' | 'settings';

type ListShellState = {
    home: LibraryHomeSurfaceProps | null;
    /** 打开着集合时，跳回首页（整个关掉导航栈）；在首页时为 null。 */
    popToHome: (() => void) | null;
    /** 打开着的集合（侧栏据它高亮）；在首页时为 null。 */
    openCollection: LibraryCollectionDescriptor | null;
    /** 退回首页之后要打开的集合：弹栈走浏览器历史，是异步的，等首页重新可交互再打开。 */
    pendingCollection: LibraryCollectionDescriptor | null;
    /**
     * 首页这一层画什么：mine 是把各处的歌合成一张的总表，browse 是侧栏选中的那个来源。
     * 手机上这两样是「资料库」里的一页：设它的同时切到资料库页签、翻到那一页。
     */
    view: 'mine' | 'browse';
    setView: (view: 'mine' | 'browse') => void;
    /** 手机排法的页签：主页（推荐）、搜索、资料库；设置是另开的整页设置。 */
    phoneTab: PhoneTab;
    setPhoneTab: (tab: PhoneTab) => void;
    /** 资料库页签停在目录（index）还是目录点进去的那一页（page，画 view）。 */
    libraryAt: 'index' | 'page';
    setLibraryAt: (at: 'index' | 'page') => void;
    /** 主页上打开着的那份推荐歌单（id）；没打开时为 null。 */
    homeMix: string | null;
    setHomeMix: (id: string | null) => void;
    /** 展开着歌单的平台。 */
    expandedProviders: Readonly<Record<string, boolean>>;
    /**
     * 侧栏要回首页时从集合里退出来：退栈是浏览器后退，落地时宿主照那一格历史恢复搜索页（集合是从搜索结果里打开的就会）。
     * 侧栏的去处都不要搜索页，退到首页后舞台再把它收起。
     */
    hideSearchAfterPop: boolean;
    setHideSearchAfterPop: (hide: boolean) => void;
    setHome: (home: LibraryHomeSurfaceProps | null) => void;
    enterLayer: (collection: LibraryCollectionDescriptor, popToHome: () => void) => void;
    leaveLayer: (popToHome: () => void) => void;
    setPendingCollection: (collection: LibraryCollectionDescriptor | null) => void;
    toggleProvider: (providerId: string, expanded: boolean) => void;
};

export const useListShellStore = create<ListShellState>(set => ({
    home: null,
    popToHome: null,
    openCollection: null,
    pendingCollection: null,
    expandedProviders: {},
    phoneTab: 'home',
    setPhoneTab: phoneTab => {
        usePhoneDockStore.getState().setActiveTab(phoneTab);
        set({ phoneTab });
    },
    libraryAt: 'index',
    setLibraryAt: libraryAt => set({ libraryAt }),
    homeMix: null,
    setHomeMix: homeMix => set({ homeMix }),
    hideSearchAfterPop: false,
    setHideSearchAfterPop: hideSearchAfterPop => set({ hideSearchAfterPop }),
    view: 'mine',
    setView: view => {
        usePhoneDockStore.getState().setActiveTab('library');
        set({ view, phoneTab: 'library', libraryAt: 'page' });
    },
    setHome: home => set({ home }),
    enterLayer: (collection, popToHome) => set({ openCollection: collection, popToHome }),
    // 嵌套的两层互相顶替时，旧的一层后卸载：只清自己放的。
    leaveLayer: popToHome => set(state => (state.popToHome === popToHome ? { openCollection: null, popToHome: null } : {})),
    setPendingCollection: pendingCollection => set({ pendingCollection }),
    toggleProvider: (providerId, expanded) => set(state => ({
        expandedProviders: { ...state.expandedProviders, [providerId]: expanded },
    })),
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
