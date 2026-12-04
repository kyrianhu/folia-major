import React from 'react';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

// src/library/suites/list/ListFilterInput.tsx
// 页头上的筛选框：在当前列表里筛，不是搜索。Esc 由页面的按键处理（先清空，再返回）。

type ListFilterInputProps = { value: string; onChange: (value: string) => void; inputRef?: React.Ref<HTMLInputElement>; placeholder?: string };

const ListFilterInput: React.FC<ListFilterInputProps> = ({ value, onChange, inputRef, placeholder }) => {
    const { t } = useTranslation();
    return (
        <label className="flex h-9 w-56 min-w-0 shrink items-center max-sm:w-full max-sm:basis-full gap-2 rounded-full bg-[color-mix(in_srgb,var(--text-primary)_7%,transparent)] px-3 focus-within:ring-1 focus-within:ring-[color-mix(in_srgb,var(--text-primary)_30%,transparent)]">
            <Search size={15} className="shrink-0 opacity-50" aria-hidden />
            <input
                ref={inputRef}
                value={value}
                onChange={event => onChange(event.target.value)}
                placeholder={placeholder ?? t('libraryList.filterPlaceholder')}
                aria-label={placeholder ?? t('libraryList.filterPlaceholder')}
                data-list-filter
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-45"
                style={{ color: 'var(--text-primary)' }}
            />
            {value && (
                <button type="button" onClick={() => onChange('')} aria-label={t('libraryList.clearFilter')} className="shrink-0 opacity-50 hover:opacity-100">
                    <X size={14} />
                </button>
            )}
        </label>
    );
};

export default ListFilterInput;
