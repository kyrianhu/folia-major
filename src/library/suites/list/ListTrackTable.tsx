import React, { useEffect, useRef, useState } from 'react';
import { List, type ListImperativeAPI } from 'react-window';
import { useTranslation } from 'react-i18next';
import { Clock3 } from 'lucide-react';
import ListTrackRow, { LIST_TRACK_GRID, LIST_TRACK_ROW_HEIGHT, type ListTrackRowProps } from './ListTrackRow';

// src/library/suites/list/ListTrackTable.tsx
// 歌曲表格：列头加虚拟列表。列头和行用同一套列宽；「来源」那一列只在 rowProps.showSource 时占宽度。

type ListTrackTableProps = {
    label: string;
    rowProps: ListTrackRowProps;
    listRef: React.Ref<ListImperativeAPI | null>;
    emptyText: React.ReactNode;
};

const ListTrackTable: React.FC<ListTrackTableProps> = ({ label, rowProps, listRef, emptyText }) => {
    const { t } = useTranslation();
    const regionRef = useRef<HTMLDivElement>(null);
    const [scrolled, setScrolled] = useState(false);
    const rowCount = rowProps.rowDisplayIndexes.length;
    useEffect(() => setScrolled(false), [label]);

    return (
        <div
            className="flex min-h-0 flex-1 flex-col"
            style={{ '--list-source-col': rowProps.showSource ? '112px' : '0px' } as React.CSSProperties}
        >
            <div className={`custom-scrollbar list-scroll shrink-0 overflow-hidden border-b px-3 text-[12px] ${scrolled ? 'border-[color-mix(in_srgb,var(--text-primary)_12%,transparent)]' : 'border-transparent'}`}>
                <div className={`${LIST_TRACK_GRID} h-8 !px-2 opacity-45`}>
                    <span className="text-center">{t('libraryTui.columnIndex')}</span>
                    <span>{t('libraryTui.columnTitle')}</span>
                    <span>{t('libraryTui.columnArtist')}</span>
                    <span>{t('libraryTui.columnAlbum')}</span>
                    <span>{rowProps.showSource ? t('libraryList.columnSource') : ''}</span>
                    <span className="flex justify-end" title={t('libraryTui.columnTime')}><Clock3 size={14} aria-label={t('libraryTui.columnTime')} /></span>
                    <span />
                </div>
            </div>
            <div ref={regionRef} role="listbox" aria-label={label} className="relative min-h-0 flex-1">
                {rowCount === 0 ? (
                    <div className="px-6 py-10 text-[13px] text-[color:color-mix(in_srgb,var(--text-primary)_55%,transparent)]" data-list-empty>{emptyText}</div>
                ) : (
                    <List
                        listRef={listRef}
                        rowCount={rowCount}
                        rowHeight={LIST_TRACK_ROW_HEIGHT}
                        rowComponent={ListTrackRow}
                        rowProps={rowProps}
                        overscanCount={8}
                        onScroll={event => setScrolled(event.currentTarget.scrollTop > 0)}
                        className="custom-scrollbar list-scroll"
                        style={{ height: '100%', width: '100%', paddingBottom: 12 }}
                    />
                )}
            </div>
        </div>
    );
};

export default ListTrackTable;
