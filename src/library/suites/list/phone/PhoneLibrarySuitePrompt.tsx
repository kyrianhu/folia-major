import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { useReducedMotionFor } from '../../../../hooks/useReducedMotionFor';
import { useSafeAreaStore } from '../../../../services/androidSystemBars';
import { useAppViewStore } from '../../../../stores/useAppViewStore';
import { getStoredString, setStoredString } from '../../../../stores/storagePrimitives';
import { LibrarySuitePicture } from '../../../../components/modal/settings/pages/pictures';
import { chooseLibrarySuite, listLibrarySuiteOptions, useActiveLibrarySuiteId } from '../../../app/librarySuiteChoice';
import { hasLibrarySuiteChoice } from '../../../registry';
import { LIBRARY_SUITE_INITIAL_CHOICE } from '../../../core/suite/librarySuites';
import type { LibrarySuiteId } from '../../../core/suite/suite.contract';
import { useListShellStore } from '../listShellStore';

// src/library/suites/list/phone/PhoneLibrarySuitePrompt.tsx
// 手机上第一次点开「资料库」页签时问一次：资料库用哪种界面（列表 / 网格 / 布拉维晶格）。默认是安卓构建的初始选择（现为网格），
// 选中的就是此刻在用的那套；点「就用这个」才切，点空白处就保持原样。只问一次（记在 localStorage），
// 之后在「设置 → 资料库」里随时能改（同一条 chooseLibrarySuite）。

const PROMPTED_STORAGE_KEY = 'folia_phone_library_suite_prompted';
/** 问的几套与顺序。构建里没有的跳过；标「默认」的是构建的初始选择。 */
const PROMPT_SUITES: readonly LibrarySuiteId[] = ['list', 'grid', 'bravais'];
const SHEET_SPRING = { type: 'spring' as const, stiffness: 320, damping: 34, mass: 0.9 };

const wasPrompted = (): boolean => getStoredString(PROMPTED_STORAGE_KEY, '') === '1';

const PhoneLibrarySuitePrompt: React.FC = () => {
    const { t } = useTranslation();
    const reduced = useReducedMotionFor('uiMicroMotion');
    const safeBottom = useSafeAreaStore(state => state.bottom);
    const phoneTab = useListShellStore(state => state.phoneTab);
    const onHome = useAppViewStore(state => state.view === 'home');
    const activeSuiteId = useActiveLibrarySuiteId();
    const [open, setOpen] = useState(false);
    const [picked, setPicked] = useState<LibrarySuiteId>(activeSuiteId);

    const available = new Set(listLibrarySuiteOptions().map(option => option.id));
    const suites = PROMPT_SUITES.filter(id => available.has(id));

    useEffect(() => {
        if (open || phoneTab !== 'library' || !onHome) return;
        if (!hasLibrarySuiteChoice() || suites.length < 2 || wasPrompted()) return;
        // 记下「问过了」放在弹出的这一刻：哪怕这次直接退出应用，也不会每次进资料库都问。
        setStoredString(PROMPTED_STORAGE_KEY, '1');
        setPicked(activeSuiteId);
        setOpen(true);
    }, [activeSuiteId, onHome, open, phoneTab, suites.length]);

    // 返回键先关这张抽屉（保持原样），不让它落到底下去换页签或退出应用。
    useEffect(() => {
        if (!open) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            setOpen(false);
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [open]);

    const close = () => setOpen(false);
    const confirm = () => {
        if (picked !== activeSuiteId) chooseLibrarySuite(picked);
        setOpen(false);
    };

    if (typeof document === 'undefined') return null;
    return createPortal(
        <AnimatePresence>
            {open && (
                <motion.div
                    key="phone-library-suite-prompt"
                    data-folia-themed-overlay="true"
                    className="fixed inset-0 z-[260] flex items-end justify-center bg-black/45"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reduced ? 0 : 0.2 }}
                    onClick={close}
                >
                    <motion.div
                        role="dialog"
                        aria-modal="true"
                        aria-label={t('libraryList.suitePromptTitle')}
                        data-phone-library-suite-prompt
                        className="w-full max-w-[560px] overflow-hidden rounded-t-[28px] border-t border-[var(--ph-border)] px-5 pt-2.5 shadow-[0_-16px_48px_rgba(0,0,0,0.28)]"
                        style={{
                            paddingBottom: Math.max(20, safeBottom + 18),
                            backgroundColor: 'var(--ph-sheet)',
                            color: 'var(--ph-sheet-ink)',
                            // 设置页的示意图用 --st-* 变量取色，这里换成手机抽屉的颜色。
                            '--st-t1': 'var(--ph-sheet-ink)',
                            '--st-raise': 'var(--ph-sheet)',
                            '--st-line': 'var(--ph-border)',
                        } as React.CSSProperties}
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={reduced ? { duration: 0 } : SHEET_SPRING}
                        onClick={event => event.stopPropagation()}
                    >
                        <div className="ph-sheet-handle mx-auto mb-3.5" />
                        <h2 className="text-[19px] font-bold tracking-[-0.02em]">{t('libraryList.suitePromptTitle')}</h2>
                        <p className="mt-1 text-[13px] leading-[18px]" style={{ color: 'var(--ph-sheet-muted)' }}>
                            {t('libraryList.suitePromptDesc')}
                        </p>
                        <div role="radiogroup" aria-label={t('libraryList.suitePromptTitle')} className="mt-4 flex flex-col gap-2">
                            {suites.map(id => {
                                const selected = id === picked;
                                return (
                                    <button
                                        key={id}
                                        type="button"
                                        role="radio"
                                        aria-checked={selected}
                                        data-phone-library-suite-option={id}
                                        onClick={() => setPicked(id)}
                                        className="ph-press flex w-full items-center gap-3 rounded-[16px] p-2.5 text-left"
                                        style={{
                                            backgroundColor: selected ? 'color-mix(in srgb, var(--text-accent) 12%, transparent)' : 'var(--ph-surface)',
                                            boxShadow: selected ? 'inset 0 0 0 1.5px var(--text-accent)' : 'inset 0 0 0 1px var(--ph-border)',
                                        }}
                                    >
                                        <span
                                            aria-hidden
                                            className="relative block h-12 w-[72px] shrink-0 overflow-hidden rounded-[10px]"
                                            style={{ backgroundColor: 'var(--ph-surface-strong)' }}
                                        >
                                            <LibrarySuitePicture suite={id} />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center gap-1.5">
                                                <span className="text-[15px] font-semibold leading-5">{t(`libraryList.suitePromptName_${id}`)}</span>
                                                {id === LIBRARY_SUITE_INITIAL_CHOICE && (
                                                    <span
                                                        className="rounded-full px-1.5 text-[10.5px] font-semibold leading-[16px]"
                                                        style={{ backgroundColor: 'var(--ph-surface-strong)', color: 'var(--ph-sheet-muted)' }}
                                                    >
                                                        {t('libraryList.suitePromptDefault')}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="mt-0.5 block text-[12.5px] leading-[17px]" style={{ color: 'var(--ph-sheet-muted)' }}>
                                                {t(`options.librarySuitePhone_${id}`)}
                                            </span>
                                        </span>
                                        <span
                                            aria-hidden
                                            className="grid h-6 w-6 shrink-0 place-items-center rounded-full"
                                            style={selected
                                                ? { backgroundColor: 'var(--text-accent)', color: 'var(--text-on-accent, #fff)' }
                                                : { boxShadow: 'inset 0 0 0 1.5px var(--ph-border-strong, var(--ph-border))' }}
                                        >
                                            {selected && <Check size={14} strokeWidth={3} />}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <p className="mt-3 text-[12px] leading-4" style={{ color: 'var(--ph-sheet-muted)' }}>{t('libraryList.suitePromptHint')}</p>
                        <button
                            type="button"
                            data-phone-library-suite-confirm
                            onClick={confirm}
                            className="ph-press mt-4 flex h-12 w-full items-center justify-center rounded-full text-[15px] font-semibold"
                            style={{ backgroundColor: 'var(--text-accent)', color: 'var(--text-on-accent, #fff)' }}
                        >
                            {t('libraryList.suitePromptConfirm')}
                        </button>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>,
        document.body,
    );
};

export default PhoneLibrarySuitePrompt;
