import React from 'react';
import type { LibraryHomeCard } from '../../core/home/homeModel.contract';
import ListCover from './ListCover';

// src/library/suites/list/ListCardGrid.tsx
// 首页各页的卡片：歌单、专辑、歌手、文件夹、电台。紧凑的封面格子，名字和一行说明写在下面；离屏的格子不排版（list.css）。

type ListCardGridProps = {
    cards: readonly LibraryHomeCard[];
    kind: 'collection' | 'artist' | 'folder';
    trackCountLabel: (count: number) => string;
    onOpen: (card: LibraryHomeCard) => void;
};

const ListCardGrid: React.FC<ListCardGridProps> = ({ cards, kind, trackCountLabel, onOpen }) => (
    <div className="grid gap-x-4 gap-y-5 px-5 pb-8 [grid-template-columns:repeat(auto-fill,minmax(148px,1fr))]">
        {cards.map(card => (
            <button
                key={`${card.type ?? ''}:${card.id}`}
                type="button"
                data-list-card={card.id}
                onClick={() => onOpen(card)}
                className="list-card group min-w-0 rounded-xl p-2 text-left transition hover:bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] focus-visible:bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] focus-visible:outline-none"
            >
                <ListCover
                    url={card.coverUrl}
                    size={168}
                    kind={kind === 'artist' ? 'artist' : card.type === 'folder' ? 'folder' : kind}
                    className="aspect-square w-full"
                />
                <span className={`mt-2 block truncate text-[13px] font-medium ${kind === 'artist' ? 'text-center' : ''}`}>{card.name}</span>
                <span className={`mt-0.5 block truncate text-[12px] opacity-50 ${kind === 'artist' ? 'text-center' : ''}`}>
                    {[card.trackCount !== undefined ? trackCountLabel(card.trackCount) : '', kind === 'artist' ? '' : card.description].filter(Boolean).join(' · ')}
                </span>
            </button>
        ))}
    </div>
);

export default ListCardGrid;
