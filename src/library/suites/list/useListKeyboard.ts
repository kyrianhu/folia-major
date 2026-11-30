import { isCommandPaletteOnScreen } from '../../../utils/commandPaletteOpen';
import { useEffect, useRef } from 'react';

// src/library/suites/list/useListKeyboard.ts
// 集合 / 歌手页的按键：↑↓ PgUp PgDn Home End 移动，Enter 播放，Esc 先撤筛选再返回，Cmd/Ctrl+F 到筛选框。
// 在输入框里打字、焦点在按钮上（Enter / 空格是按按钮）时让开；弹窗开着时宿主不再可交互，这里也就停了。

type ListKeyboard = {
    isActive: boolean;
    pageSize: number;
    rowCount: number;
    moveFocus: (resolve: (current: number) => number) => void;
    onPlayFocused: () => void;
    onEscape: () => void;
    onFocusFilter: () => void;
};

const isTyping = (target: EventTarget | null) => (
    target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
);

export const useListKeyboard = (params: ListKeyboard): void => {
    const latest = useRef(params);
    latest.current = params;
    useEffect(() => {
        if (!params.isActive) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || isCommandPaletteOnScreen()) return;
            const { moveFocus, onPlayFocused, onEscape, onFocusFilter, pageSize, rowCount } = latest.current;
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
                event.preventDefault();
                onFocusFilter();
                return;
            }
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                onEscape();
                return;
            }
            if (isTyping(event.target)) return;
            const move = (resolve: (current: number) => number) => {
                event.preventDefault();
                moveFocus(resolve);
            };
            if (event.key === 'ArrowDown') move(row => row + 1);
            else if (event.key === 'ArrowUp') move(row => (row < 0 ? 0 : row - 1));
            else if (event.key === 'PageDown') move(row => row + pageSize);
            else if (event.key === 'PageUp') move(row => row - pageSize);
            else if (event.key === 'Home') move(() => 0);
            else if (event.key === 'End') move(() => rowCount - 1);
            else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
                event.preventDefault();
                onPlayFocused();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [params.isActive]);
};
