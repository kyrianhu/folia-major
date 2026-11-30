import React, { useState } from 'react';
import { Disc3, Folder, ListMusic, Mic2 } from 'lucide-react';
import { getSizedCoverUrl } from '../../../utils/coverUrl';

// src/library/suites/list/ListCover.tsx
// 列表里的封面：按显示尺寸的两倍取图，懒加载；没有封面或加载失败时画一个中性的占位图标。

type ListCoverProps = {
    url?: string | null;
    size: number;
    kind?: 'song' | 'collection' | 'artist' | 'folder';
    className?: string;
};

const ICONS = { song: Disc3, collection: ListMusic, artist: Mic2, folder: Folder } as const;

const ListCover: React.FC<ListCoverProps> = ({ url, size, kind = 'song', className = '' }) => {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const src = url ? getSizedCoverUrl(url, size * 2) : undefined;
    const Icon = ICONS[kind];
    const round = kind === 'artist' ? 'rounded-full' : 'rounded-md';
    return (
        <span
            className={`relative grid shrink-0 place-items-center overflow-hidden ${round} bg-[color-mix(in_srgb,var(--text-primary)_8%,transparent)] ${className}`}
        >
            {src && failedUrl !== src ? (
                <img
                    src={src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onError={() => setFailedUrl(src)}
                    className="absolute inset-0 h-full w-full object-cover"
                />
            ) : (
                <Icon size={Math.max(14, Math.round(size * 0.36))} className="opacity-35" aria-hidden />
            )}
        </span>
    );
};

export default ListCover;
