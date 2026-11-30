import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// src/library/suites/list/ListPageHeader.tsx
// 列表界面里各页共用的零件：页顶的拖拽留白、返回键、按钮、分段页签。

/** 桌面版自绘标题栏的拖拽区盖在窗口最上面 32px：各页的内容从它下面开始。 */
export const LIST_TITLEBAR_GUTTER = 'pt-10';

export const ListBackButton: React.FC<{ onClick: () => void }> = ({ onClick }) => {
    const { t } = useTranslation();
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={t('libraryTui.back')}
            title={t('libraryTui.back')}
            data-list-back
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] transition hover:bg-[color-mix(in_srgb,var(--text-primary)_14%,transparent)]"
        >
            <ChevronLeft size={18} />
        </button>
    );
};

type ListButtonProps = {
    icon?: React.ReactNode;
    children?: React.ReactNode;
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
    primary?: boolean;
    disabled?: boolean;
    title?: string;
    pressed?: boolean;
    name?: string;
};

export const ListButton: React.FC<ListButtonProps> = ({ icon, children, onClick, primary, disabled, title, pressed, name }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={title}
        aria-label={children ? undefined : title}
        aria-pressed={pressed}
        data-list-action={name}
        className={`inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${children ? 'px-4' : 'w-9'} ${
            primary
                ? 'bg-[var(--text-accent)] text-[color:var(--text-on-accent)] enabled:hover:opacity-90'
                : 'bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] enabled:hover:bg-[color-mix(in_srgb,var(--text-primary)_14%,transparent)]'
        }`}
    >
        {icon}
        {children}
    </button>
);

export type ListTab = { key: string; label: string; active: boolean; disabledReason?: string };

export const ListTabs: React.FC<{ tabs: readonly ListTab[]; label: string; onSelect: (key: string) => void }> = ({ tabs, label, onSelect }) => (
    <div role="tablist" aria-label={label} className="inline-flex max-w-full shrink-0 overflow-x-auto rounded-full bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] p-1">
        {tabs.map(tab => (
            <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={tab.active}
                disabled={Boolean(tab.disabledReason)}
                title={tab.disabledReason}
                data-list-tab={tab.key}
                onClick={() => onSelect(tab.key)}
                className={`h-7 whitespace-nowrap rounded-full px-3.5 text-[13px] transition disabled:cursor-not-allowed disabled:opacity-35 ${
                    tab.active
                        ? 'bg-[color-mix(in_srgb,var(--text-primary)_14%,transparent)] font-semibold'
                        : 'opacity-65 enabled:hover:opacity-100'
                }`}
            >
                {tab.label}
            </button>
        ))}
    </div>
);
