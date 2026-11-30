import React, { useEffect, useRef, useState } from 'react';
import { Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ListButton } from './ListPageHeader';

// src/library/suites/list/ListMenu.tsx
// 页头上的「更多」菜单：不常用的集合动作收在这里。点外面、Esc、选一项都会收起。

export type ListMenuItem = { id: string; label: string; onSelect: () => void; danger?: boolean; disabled?: boolean };

const ListMenu: React.FC<{ items: readonly ListMenuItem[] }> = ({ items }) => {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return undefined;
        const onPointerDown = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
        };
        // 捕获阶段：菜单开着时 Esc 只收菜单，不轮到页面的「返回」。
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            event.preventDefault();
            setIsOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown, true);
        };
    }, [isOpen]);

    if (items.length === 0) return null;
    return (
        <div ref={rootRef} className="relative shrink-0">
            <ListButton name="more" icon={<Ellipsis size={18} />} title={t('libraryList.more')} pressed={isOpen} onClick={() => setIsOpen(open => !open)} />
            {isOpen && (
                <div role="menu" className="absolute right-0 top-11 z-20 min-w-48 rounded-xl border border-[color-mix(in_srgb,var(--text-primary)_12%,transparent)] bg-[color-mix(in_srgb,var(--text-primary)_6%,var(--bg-color))] p-1.5 shadow-2xl">
                    {items.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            disabled={item.disabled}
                            data-list-menu-item={item.id}
                            onClick={() => {
                                setIsOpen(false);
                                item.onSelect();
                            }}
                            className={`block w-full rounded-lg px-3 py-2 text-left text-[13px] disabled:opacity-40 enabled:hover:bg-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] ${item.danger ? 'text-red-500' : ''}`}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ListMenu;
