import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock3, Search } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../core/suite/suite.contract';
import { ALL_SEARCH_SOURCES, useSearchNavigationStore } from '../../../stores/useSearchNavigationStore';
import { Row } from './ListSidebar';
import { leaveToHome, useListShellStore } from './listShellStore';

// src/library/suites/list/ListSidebarSearch.tsx
// 侧栏顶上的搜索框：默认一次搜所有来源（本地、Navidrome、登录着的平台）。点进去时下面列出最近搜过的，上下键选、回车搜。

const RECENT_SHOWN = 8;

const ListSidebarSearch: React.FC<{ home: LibraryHomeSurfaceProps; compact: boolean }> = ({ home, compact }) => {
    const { t } = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);
    const submittedQuery = useSearchNavigationStore(state => state.searchQuery);
    const history = useSearchNavigationStore(state => state.searchHistory);
    const clearHistory = useSearchNavigationStore(state => state.clearSearchHistory);
    const [value, setValue] = useState(submittedQuery);
    const [isFocused, setIsFocused] = useState(false);
    const [picked, setPicked] = useState(-1);
    useEffect(() => setValue(submittedQuery), [submittedQuery]);

    const typed = value.trim().toLowerCase();
    // 框里还是上次搜的词：列出全部最近的；正在打字：只列含着它的。
    const recent = (typed && value.trim() !== submittedQuery ? history.filter(entry => entry.toLowerCase().includes(typed)) : history).slice(0, RECENT_SHOWN);
    const isOpen = isFocused && recent.length > 0;

    const submit = async (raw: string) => {
        const query = raw.trim();
        if (!query) return;
        inputRef.current?.blur();
        const store = useSearchNavigationStore.getState();
        const source = store.searchSourceTab || ALL_SEARCH_SOURCES;
        store.setSearchQuery(query);
        leaveToHome();
        // 这一处要的就是搜索页：退回首页后别把它收起来。
        useListShellStore.getState().setHideSearchAfterPop(false);
        const didSearch = await store.submitSearch({
            query,
            sourceTab: source,
            deps: { localSongs: home.localSongs, localLibraryCatalog: home.localLibraryCatalog, t: (key, fallback) => t(key, fallback ?? '') },
        });
        if (didSearch) home.onSearchCommitted(query, source);
    };

    if (compact) {
        return (
            <div className="px-2 pb-1">
                <Row
                    compact
                    name="search"
                    label={t('libraryList.search')}
                    icon={<Search size={18} />}
                    onClick={() => {
                        const store = useSearchNavigationStore.getState();
                        home.onSearchCommitted(store.searchQuery, store.searchSourceTab || ALL_SEARCH_SOURCES);
                    }}
                />
            </div>
        );
    }
    return (
        <form
            className="relative px-3 pb-1"
            onSubmit={event => {
                event.preventDefault();
                void submit(recent[picked] ?? value);
            }}
        >
            <label className="flex h-9 items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] px-3 focus-within:ring-1 focus-within:ring-[color-mix(in_srgb,var(--text-primary)_30%,transparent)]">
                <Search size={15} className="shrink-0 opacity-50" aria-hidden />
                <input
                    ref={inputRef}
                    value={value}
                    onChange={event => {
                        setValue(event.target.value);
                        setPicked(-1);
                    }}
                    onFocus={() => {
                        setIsFocused(true);
                        setPicked(-1);
                    }}
                    onBlur={() => setIsFocused(false)}
                    onKeyDown={event => {
                        if (!isOpen || event.nativeEvent.isComposing) return;
                        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                            event.preventDefault();
                            const step = event.key === 'ArrowDown' ? 1 : -1;
                            setPicked(current => Math.max(-1, Math.min(recent.length - 1, current + step)));
                        } else if (event.key === 'Escape') {
                            event.stopPropagation();
                            inputRef.current?.blur();
                        }
                    }}
                    placeholder={t('libraryList.searchPlaceholder')}
                    aria-label={t('libraryList.search')}
                    data-list-search
                    className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-45"
                    style={{ color: 'var(--text-primary)' }}
                />
            </label>
            {isOpen && (
                // 按下时不让输入框失焦，不然点到之前它就收了。
                <div
                    data-list-recent-searches
                    onMouseDown={event => event.preventDefault()}
                    className="absolute inset-x-3 top-10 z-10 rounded-2xl p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.35)] ring-1 ring-[color-mix(in_srgb,var(--text-primary)_10%,transparent)]"
                    style={{ backgroundColor: 'color-mix(in srgb, var(--text-primary) 8%, var(--bg-color))' }}
                >
                    <div className="flex items-center px-2 pb-1 pt-0.5 text-[11px]">
                        <span className="flex-1 font-semibold opacity-45">{t('libraryList.recentSearches')}</span>
                        <button type="button" onClick={clearHistory} className="opacity-50 hover:opacity-100">{t('libraryList.clearSearches')}</button>
                    </div>
                    {recent.map((entry, index) => (
                        <button
                            key={entry}
                            type="button"
                            onClick={() => void submit(entry)}
                            className={`flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] hover:bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] ${index === picked ? 'bg-[color-mix(in_srgb,var(--text-primary)_12%,transparent)]' : ''}`}
                        >
                            <Clock3 size={13} className="shrink-0 opacity-45" aria-hidden />
                            <span className="truncate">{entry}</span>
                        </button>
                    ))}
                </div>
            )}
        </form>
    );
};

export default ListSidebarSearch;
