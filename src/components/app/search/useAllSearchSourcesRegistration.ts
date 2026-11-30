import { useEffect, useRef } from 'react';
import { setAllSearchSourcesReader } from '../../../stores/useSearchNavigationStore';
import { readAggregateSearchSources } from './searchSources';

// src/components/app/search/useAllSearchSourcesRegistration.ts
// 把「全部来源」搜哪几家登记给搜索 store（规则在 searchSources，提交那一刻现读）。挂在 AppOverlays：播放页上也能从
// 命令面板搜，不能跟着只在首页挂着的搜索页走。曲库里有没有歌只有首页的模型知道，离开首页时记着最后一次的。

export const useAllSearchSourcesRegistration = (hasLocalSongs: boolean | undefined): void => {
    const lastRef = useRef(false);
    if (hasLocalSongs !== undefined) lastRef.current = hasLocalSongs;
    useEffect(() => {
        setAllSearchSourcesReader(() => readAggregateSearchSources(lastRef.current));
        return () => setAllSearchSourcesReader(null);
    }, []);
};
