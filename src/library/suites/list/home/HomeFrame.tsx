import React from 'react';
import { ListMusic } from 'lucide-react';
import type { LibraryHomeCard } from '../../../core/home/homeModel.contract';
import { ListTabs, type ListTab } from '../ListPageHeader';

// src/library/suites/list/home/HomeFrame.tsx
// 首页各来源共用的页头与空状态，以及按词筛卡片。

export const cardMatches = (card: LibraryHomeCard, query: string): boolean => (
    card.name.toLowerCase().includes(query) || Boolean(card.description?.toLowerCase().includes(query))
);

export const HomeHeader: React.FC<{ title: string; tabs: ListTab[]; onSelectTab: (key: string) => void; actions: React.ReactNode; filter: React.ReactNode }> = ({ title, tabs, onSelectTab, actions, filter }) => (
    <header className="shrink-0 px-5 pb-4">
        <h1 className="truncate text-[26px] font-bold leading-tight" data-list-title>{title}</h1>
        <div className="mt-3 flex items-center gap-2">
            {tabs.length > 0 && <ListTabs tabs={tabs} label={title} onSelect={onSelectTab} />}
            {actions}
            <span className="min-w-2 flex-1" />
            {filter}
        </div>
    </header>
);

export const Placeholder: React.FC<{ text: string; children?: React.ReactNode }> = ({ text, children }) => (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-4 px-6 text-center" data-list-placeholder>
        <ListMusic size={34} className="opacity-25" aria-hidden />
        <p className="text-[14px] opacity-60">{text}</p>
        {children}
    </div>
);
