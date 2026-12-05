import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Loader2, Music2, RefreshCw } from 'lucide-react';
import type { LibraryHomeSurfaceProps } from '../../../core/suite/suite.contract';
import { refreshUnifiedLibrary } from '../../../../services/unifiedLibrary/unifiedLibrary';
import { LIST_TITLEBAR_GUTTER } from '../ListPageHeader';
import { LIST_CONTENT_STYLE } from '../listLayout';
import { Sidebar } from '../ListSidebar';
import { leaveToHome, useListShellStore } from '../listShellStore';
import { useMineEntries, useMineProgress } from '../mine/useMineData';

// src/library/suites/list/phone/PhoneLibrary.tsx
// 手机的「资料库」页签：最上面是「歌曲」（各平台、本地、音乐服务器合成一张的总表，原来的「我的音乐」），
// 下面是侧栏原样的内容：我的（Folia 歌单、本地、音乐服务器）、平台（每家的歌单）。右上角刷新：重读所有来源。
// 底下一行写着合成的情况（多少首、合并了多少首、哪家没读到）。

const PhoneLibrary: React.FC<LibraryHomeSurfaceProps> = (home) => {
    const { t } = useTranslation();
    const entries = useMineEntries();
    const { isReading, naming, matching, failed, partial } = useMineProgress();
    const merged = entries.filter(entry => new Set(entry.row.versions.map(version => version.source)).size > 1).length;
    const status = [
        merged > 0 ? t('libraryList.mergedCount', { n: merged.toLocaleString() }) : '',
        naming ? t('libraryList.namingProgress', { done: naming.done, total: naming.total }) : '',
        matching ? t('libraryList.matchingProgress', { done: matching.done, total: matching.total }) : '',
        failed.length > 0 ? t('libraryList.readFailed', { names: failed.join('、') }) : '',
        partial.length > 0 ? t('libraryList.readPartly', { names: partial.join('、') }) : '',
    ].filter(Boolean).join(' · ');

    const openSongs = () => {
        home.onNativeTabSelected?.();
        useListShellStore.getState().setView('mine');
        leaveToHome();
    };

    return (
        <div
            data-library-home="list"
            data-list-phone-library
            data-ponder-page-scope="none"
            inert={!home.isInteractive || undefined}
            className={`fixed right-0 top-0 flex flex-col overflow-hidden ${LIST_TITLEBAR_GUTTER}`}
            style={LIST_CONTENT_STYLE}
        >
            <header className="flex shrink-0 items-end gap-2 px-5 pb-2">
                <h1 className="min-w-0 flex-1 truncate text-[28px] font-bold leading-tight tracking-[-0.025em]" data-list-title>{t('libraryList.phoneLibrary')}</h1>
                <button
                    type="button"
                    onClick={() => void refreshUnifiedLibrary(true)}
                    disabled={isReading}
                    aria-label={t('libraryList.refreshAll')}
                    title={t('libraryList.refreshAll')}
                    data-list-refresh
                    className="phone-pressable phone-glass relative mb-1 grid h-10 w-10 place-items-center !rounded-full disabled:opacity-60"
                >
                    <RefreshCw size={18} className={isReading ? 'animate-spin' : ''} />
                </button>
            </header>
            <div className="phone-scroll min-h-0 flex-1 overflow-y-auto">
                <div className="px-2">
                    <button
                        type="button"
                        onClick={openSongs}
                        data-list-nav="songs"
                        className="phone-pressable flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left"
                    >
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" style={{ background: 'linear-gradient(150deg, var(--text-accent), color-mix(in srgb, var(--text-accent) 55%, #000))', color: 'var(--text-on-accent)' }}>
                            <Music2 size={22} />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block text-[17px] font-semibold">{t('libraryList.phoneSongs')}</span>
                            <span className="flex items-center gap-1.5 truncate text-[12.5px] opacity-55">
                                {(isReading || naming || matching) && <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden />}
                                <span className="truncate">{t('libraryList.trackCount', { n: entries.length.toLocaleString() })}{isReading ? ` · ${t('libraryList.reading')}` : ''}</span>
                            </span>
                        </span>
                        <ChevronRight size={20} className="shrink-0 opacity-35" />
                    </button>
                </div>
                <Sidebar home={home} compact={false} showMine={false} />
                {status && <p className="px-5 pb-2 pt-1 text-[12px] leading-5 opacity-45" data-list-mine-status>{status}</p>}
            </div>
        </div>
    );
};

export default PhoneLibrary;
