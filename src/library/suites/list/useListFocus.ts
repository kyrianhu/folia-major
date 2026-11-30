import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CollectionView } from '../../core/collection/useCollectionView';
import { getLibraryBrowseSession, getLibrarySessionGeneration, registerLibrarySessionFlush, useLibraryBrowseSessionStore } from '../../core/shared/useLibraryBrowseSessionStore';

// src/library/suites/list/useListFocus.ts
// 表格的焦点行：按条目键记，筛选、排序、分页之后仍是同一首；初值取自浏览会话（从别的界面切过来、从嵌套的专辑返回）。
// 没动过焦点时不写会话，免得把别的界面记下的那首盖成第一行。

export const useListFocus = (sessionKey: string, view: CollectionView) => {
    const rowDisplayIndexes = useMemo(
        () => view.matchIndexes ?? view.displayTracks.map((_, index) => index),
        [view.displayTracks, view.matchIndexes],
    );
    const rowKeys = useMemo(() => rowDisplayIndexes.map(index => view.entryKeyAt(index) ?? ''), [rowDisplayIndexes, view]);
    const rowOfKey = useMemo(() => new Map(rowKeys.map((key, row) => [key, row])), [rowKeys]);
    const [focusedKey, setFocusedKey] = useState<string | null>(() => getLibraryBrowseSession(sessionKey).focusedEntryKey);
    const focusedRow = focusedKey === null ? -1 : rowOfKey.get(focusedKey) ?? -1;
    const focusedKeyRef = useRef(focusedKey);
    focusedKeyRef.current = focusedKey;
    const touchedRef = useRef(false);
    const generationRef = useRef(getLibrarySessionGeneration(sessionKey));

    const focusRow = useCallback((row: number) => {
        touchedRef.current = true;
        setFocusedKey(rowKeys[row] ?? null);
    }, [rowKeys]);
    const moveFocus = useCallback((resolve: (current: number) => number) => {
        if (rowKeys.length === 0) return;
        touchedRef.current = true;
        setFocusedKey(rowKeys[Math.max(0, Math.min(resolve(focusedRow), rowKeys.length - 1))]);
    }, [focusedRow, rowKeys]);
    const flush = useCallback(() => {
        if (!touchedRef.current || !focusedKeyRef.current) return;
        // 挂载以来会话被清过（按了返回 = 看完了）：不再写回。
        if (getLibrarySessionGeneration(sessionKey) !== generationRef.current) return;
        useLibraryBrowseSessionStore.getState().setFocusedEntry(sessionKey, focusedKeyRef.current);
    }, [sessionKey]);
    useEffect(() => registerLibrarySessionFlush(sessionKey, flush), [flush, sessionKey]);
    useEffect(() => flush, [flush]);

    return { rowDisplayIndexes, rowKeys, focusedRow, focusRow, moveFocus };
};
