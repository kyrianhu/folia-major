import React from 'react';
import { HardDrive, Server } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { omni } from '../../../../services/onlineMusic/omni';
import { PlatformMark } from '../../../../components/login/PlatformMark';
import type { LibraryVersion } from '../../../../utils/unifiedLibrary';

// src/library/suites/list/mine/ListVersionMarks.tsx
// 总表一行的来源：这首歌在哪几处有，每处一个记号。第一个是会放的那一处；点别的就放那一处。

const MAX_MARKS = 4;

export const useSourceLabel = () => {
    const { t } = useTranslation();
    return (source: string) => (
        source === 'local' ? t('search.sourceLocal') : source === 'navidrome' ? t('search.sourceNavidrome') : omni.getProviderLabel(source)
    );
};

export const SourceIcon: React.FC<{ source: string; label: string; size: number }> = ({ source, label, size }) => {
    if (source !== 'local' && source !== 'navidrome') return <PlatformMark providerId={source} label={label} size={size} />;
    const Icon = source === 'local' ? HardDrive : Server;
    return (
        <span className="grid place-items-center" style={{ width: size, height: size }} aria-hidden>
            <Icon size={Math.round(size * 0.82)} />
        </span>
    );
};

type ListVersionMarksProps = {
    /** 按该放哪一处排好的。 */
    ranked: readonly LibraryVersion[];
    onPlay: (version: LibraryVersion) => void;
};

const ListVersionMarks: React.FC<ListVersionMarksProps> = ({ ranked, onPlay }) => {
    const { t } = useTranslation();
    const labelOf = useSourceLabel();
    // 同一个平台上的两条（单曲和专辑里的同一首）只画一个记号。
    const shown = ranked.filter((version, index) => ranked.findIndex(other => other.source === version.source) === index).slice(0, MAX_MARKS);
    return (
        <span className="flex items-center gap-1" data-list-versions={ranked.map(version => version.source).join(' ')}>
            {shown.map((version, index) => {
                const label = labelOf(version.source);
                return (
                    <button
                        key={version.source}
                        type="button"
                        title={t(index === 0 ? 'libraryList.playsFrom' : 'libraryList.playFrom', { name: label })}
                        aria-label={t(index === 0 ? 'libraryList.playsFrom' : 'libraryList.playFrom', { name: label })}
                        data-list-version={version.source}
                        onClick={event => {
                            event.stopPropagation();
                            onPlay(version);
                        }}
                        onDoubleClick={event => event.stopPropagation()}
                        className={`grid h-6 w-6 place-items-center rounded-full transition hover:bg-[color-mix(in_srgb,var(--text-primary)_12%,transparent)] ${index === 0 ? '' : 'opacity-45 hover:opacity-100'}`}
                    >
                        <SourceIcon source={version.source} label={label} size={17} />
                    </button>
                );
            })}
        </span>
    );
};

export default ListVersionMarks;
