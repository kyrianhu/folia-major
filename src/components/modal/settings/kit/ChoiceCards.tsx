import React from 'react';
import { Check } from 'lucide-react';
import { useRowAria } from './Row';

// src/components/modal/settings/kit/ChoiceCards.tsx
// 手机上的「几选一」：一行一张整宽的卡片，左边一小张示意图，右边名字和一句说明，选中的那张描主题色边、右边打勾。
// PictureChoice（96×64 的小图一排）在手机的窄行里会折成两行、挤到右边去，说明也放不下；这里放在行的下面（Row 的 below）。
// 示意图和 PictureChoice 同一套（pictures.tsx，用设置的颜色变量画）。

type ChoiceCardsProps<T extends string> = {
    value: T;
    options: ReadonlyArray<{ value: T; label: string; description?: string; picture?: React.ReactNode; disabled?: boolean }>;
    /** 点了另一张才调；点正选着的那张什么都不做。 */
    onChange: (value: T) => void;
    disabled?: boolean;
};

export const ChoiceCards = <T extends string>({ value, options, onChange, disabled }: ChoiceCardsProps<T>): React.ReactElement => (
    <div role="radiogroup" {...useRowAria()} aria-disabled={disabled || undefined} className={`flex flex-col gap-2${disabled ? ' pointer-events-none opacity-40' : ''}`}>
        {options.map(option => {
            const optionDisabled = Boolean(disabled || option.disabled);
            const selected = !optionDisabled && option.value === value;
            return (
                <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-disabled={optionDisabled || undefined}
                    disabled={optionDisabled}
                    onClick={() => {
                        if (!optionDisabled && !selected) onChange(option.value);
                    }}
                    className={`st-t-fast flex w-full items-center gap-3 rounded-[14px] p-2.5 text-left transition-[box-shadow,background-color] ${optionDisabled
                        ? 'cursor-not-allowed bg-[var(--st-fill)] opacity-45 shadow-[inset_0_0_0_1px_var(--st-line)]'
                        : selected
                            ? 'active:scale-[0.985] bg-[color-mix(in_srgb,var(--st-accent)_10%,transparent)] shadow-[inset_0_0_0_1.5px_var(--st-accent)]'
                            : 'active:scale-[0.985] bg-[var(--st-fill)] shadow-[inset_0_0_0_1px_var(--st-line)]'}`}
                >
                    {option.picture && (
                        <span aria-hidden className="relative block h-12 w-[72px] shrink-0 overflow-hidden rounded-[9px] bg-[var(--st-pv)] shadow-[inset_0_0_0_1px_var(--st-line)]">
                            {option.picture}
                        </span>
                    )}
                    <span className="min-w-0 flex-1">
                        <span className="block text-[14.5px] font-semibold leading-5 text-[color:var(--st-t1)]">{option.label}</span>
                        {option.description && (
                            <span className="mt-0.5 block text-[12.5px] leading-[17px] text-[color:var(--st-t2)]">{option.description}</span>
                        )}
                    </span>
                    <span
                        aria-hidden
                        className={`grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors ${selected ? 'bg-[var(--st-accent)] text-[color:var(--st-win)]' : 'shadow-[inset_0_0_0_1.5px_var(--st-line2)]'}`}
                    >
                        {selected && <Check size={14} strokeWidth={3} />}
                    </span>
                </button>
            );
        })}
    </div>
);

export default ChoiceCards;
