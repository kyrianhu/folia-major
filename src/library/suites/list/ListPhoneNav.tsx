import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Library, LibraryBig, Search, Settings, X } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import { openSettings } from '../../../stores/useSettingsModalStore';
import { useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import { LIST_BOTTOM_INSET, LIST_TABBAR_HEIGHT } from './listLayout';
import { leaveToHome, useListShellStore } from './listShellStore';

// src/library/suites/list/ListPhoneNav.tsx
// 手机排法的导航：底部一排页签（我的音乐、搜索、资料库、设置），代替桌面的侧栏。「资料库」「搜索」拉起一整页，
// 里面就是侧栏原样的内容（搜索框、我的、各平台的歌单），选中一处、提交搜索就收起。
// 舞台在宿主一个 z-10 的层里，搜索页（z-50）在它上面：那一页要盖住搜索页，所以挂到应用外壳上（主题变量也在那里）；
// 页签条留在舞台里，弹窗照旧盖得住它。

type TabProps = {
    icon: React.ReactNode;
    label: string;
    active: boolean;
    name: string;
    onClick: () => void;
};

const Tab: React.FC<TabProps> = ({ icon, label, active, name, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        data-list-phone-tab={name}
        className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] transition ${active ? 'font-semibold' : 'opacity-55'}`}
        style={{ color: active ? 'var(--text-accent)' : undefined }}
    >
        {icon}
        <span className="max-w-full truncate">{label}</span>
    </button>
);

type ListPhoneNavProps = {
    home: LibraryHomeSurfaceProps | null;
    /** 资料库那一页的内容：侧栏的搜索框与导航，由舞台给。 */
    sheet: React.ReactNode;
    style: React.CSSProperties;
};

const ListPhoneNav: React.FC<ListPhoneNavProps> = ({ home, sheet, style }) => {
    const { t } = useTranslation();
    const sheetOpen = useListShellStore(state => state.phoneSheet);
    const setSheet = useListShellStore(state => state.setPhoneSheet);
    const view = useListShellStore(state => state.view);
    const openCollection = useListShellStore(state => state.openCollection);
    const isSearchOpen = useSearchNavigationStore(state => state.isSearchOpen);
    const sheetRef = useRef<HTMLDivElement>(null);

    // 「搜索」拉起的那一页：把光标放进搜索框，键盘直接弹出来。
    useEffect(() => {
        if (sheetOpen !== 'search') return;
        const input = sheetRef.current?.querySelector<HTMLInputElement>('[data-list-search]');
        input?.focus();
    }, [sheetOpen]);

    // 安卓的返回键先收起这一页（宿主的返回在冒泡阶段，这里在捕获阶段先拦下）。
    useEffect(() => {
        if (!sheetOpen) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            event.preventDefault();
            setSheet(null);
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [setSheet, sheetOpen]);

    const goMine = () => {
        setSheet(null);
        home?.onNativeTabSelected?.();
        useSearchNavigationStore.getState().hideSearchOverlay();
        useListShellStore.getState().setView('mine');
        leaveToHome();
    };

    const onMine = !sheetOpen && !isSearchOpen && !openCollection && view === 'mine';
    const onSearch = sheetOpen === 'search' || (!sheetOpen && isSearchOpen);
    const onLibrary = sheetOpen === 'library' || (!sheetOpen && !isSearchOpen && (Boolean(openCollection) || view === 'browse'));

    const sheetHost = typeof document === 'undefined' ? null : document.querySelector('[data-folia-app-shell]') ?? document.body;

    return (
        <>
            {sheetOpen && sheetHost && createPortal(
                <div
                    ref={sheetRef}
                    data-list-phone-sheet={sheetOpen}
                    className="fixed inset-x-0 top-0 z-[113] flex flex-col pt-[max(12px,env(safe-area-inset-top))]"
                    style={{ ...style, bottom: LIST_BOTTOM_INSET }}
                    // 选了一处（导航行，不是展开键）或提交了搜索：这一页的事做完了。
                    onClick={event => {
                        const target = event.target as HTMLElement;
                        if (target.closest('[data-list-nav]')) setSheet(null);
                    }}
                    onSubmit={() => setSheet(null)}
                >
                    <div className="flex shrink-0 items-center gap-2 px-4 pb-2">
                        <h1 className="min-w-0 flex-1 truncate text-[24px] font-bold">
                            {t(sheetOpen === 'search' ? 'libraryList.search' : 'libraryList.phoneLibrary')}
                        </h1>
                        <button
                            type="button"
                            onClick={() => setSheet(null)}
                            aria-label={t('ui.close')}
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)]"
                        >
                            <X size={18} />
                        </button>
                    </div>
                    {sheet}
                </div>,
                sheetHost,
            )}
            <nav
                aria-label={t('libraryList.sidebar')}
                data-list-phone-tabbar
                className="fixed inset-x-0 bottom-0 z-[114] flex border-t border-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] pb-[env(safe-area-inset-bottom)]"
                style={{ ...style, height: `calc(${LIST_TABBAR_HEIGHT}px + env(safe-area-inset-bottom, 0px))` }}
            >
                <Tab name="mine" active={onMine} label={t('libraryList.myMusic')} icon={<Library size={21} />} onClick={goMine} />
                <Tab name="search" active={onSearch} label={t('libraryList.search')} icon={<Search size={21} />} onClick={() => setSheet(sheetOpen === 'search' ? null : 'search')} />
                <Tab name="library" active={onLibrary} label={t('libraryList.phoneLibrary')} icon={<LibraryBig size={21} />} onClick={() => setSheet(sheetOpen === 'library' ? null : 'library')} />
                <Tab
                    name="settings"
                    active={false}
                    label={t('libraryList.settings')}
                    icon={<Settings size={21} />}
                    onClick={() => {
                        setSheet(null);
                        openSettings('options');
                    }}
                />
            </nav>
        </>
    );
};

export default ListPhoneNav;
