import React from 'react';
import { HardDrive, Server } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SongResult } from '../../../types';
import { getPlaybackSourceRef } from '../../../utils/appPlaybackGuards';
import { omni } from '../../../services/onlineMusic/omni';
import { PlatformMark } from '../../../components/login/PlatformMark';

// src/library/suites/list/ListSourceMark.tsx
// 一首歌来自哪里：平台的记号加短名，本地是硬盘，Navidrome 是服务器。混着几个来源的列表才显示这一列。

const ListSourceMark: React.FC<{ track: SongResult }> = ({ track }) => {
    const { t } = useTranslation();
    const ref = getPlaybackSourceRef(track);
    if (ref.kind === 'online') {
        const label = omni.getProviderLabel(ref.providerId);
        return (
            <span className="inline-flex max-w-full items-center gap-1.5 text-[12px]">
                <PlatformMark providerId={ref.providerId} label={label} size={16} />
                <span className="truncate opacity-60">{label}</span>
            </span>
        );
    }
    const isServer = ref.kind === 'navidrome';
    const Icon = isServer ? Server : HardDrive;
    return (
        <span className="inline-flex max-w-full items-center gap-1.5 text-[12px] opacity-60">
            <Icon size={14} className="shrink-0" aria-hidden />
            <span className="truncate">{t(isServer ? 'search.sourceNavidrome' : 'search.sourceLocal')}</span>
        </span>
    );
};

export default ListSourceMark;
