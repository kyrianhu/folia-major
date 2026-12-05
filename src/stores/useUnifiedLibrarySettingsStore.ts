import { create } from 'zustand';
import { IS_ANDROID_WEBVIEW } from '../utils/platform';
import { getStoredBoolean, getStoredString, setStoredBoolean, setStoredString } from './storagePrimitives';

// src/stores/useUnifiedLibrarySettingsStore.ts
// 「我的音乐」总表的选项：同一首歌有好几处时放哪一处、收哪些歌、要不要联网认同一首、歌名要不要按国区叫法。

export type UnifiedPrefer = 'quality' | 'order';
/** liked：各平台喜欢的歌；owned：再加上自己建的歌单。 */
export type UnifiedScope = 'liked' | 'owned';

const PREFER_KEY = 'folia_unified_prefer';
const ORDER_KEY = 'folia_unified_order';
const SCOPE_KEY = 'folia_unified_scope';
const MATCH_KEY = 'folia_unified_match_online';
const NAMES_KEY = 'folia_domestic_song_names';

const readOrder = (): string[] => {
    try {
        const stored: unknown = JSON.parse(getStoredString(ORDER_KEY, '[]'));
        return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
    } catch {
        return [];
    }
};

type UnifiedLibrarySettings = {
    prefer: UnifiedPrefer;
    /** 来源的先后（平台 id、local、navidrome）。空的表示没动过，按默认的来。 */
    order: string[];
    scope: UnifiedScope;
    /** 联网认同一首：外区歌查国区名，只在一处有的歌去别的平台找。 */
    matchOnline: boolean;
    /** 歌名、歌手按国区叫法显示。 */
    domesticNames: boolean;
    setPrefer: (prefer: UnifiedPrefer) => void;
    setOrder: (order: string[]) => void;
    setScope: (scope: UnifiedScope) => void;
    setMatchOnline: (enable: boolean) => void;
    setDomesticNames: (enable: boolean) => void;
};

export const useUnifiedLibrarySettingsStore = create<UnifiedLibrarySettings>(set => ({
    prefer: getStoredString(PREFER_KEY, 'quality') === 'order' ? 'order' : 'quality',
    order: readOrder(),
    // 安卓端默认读取所有自建歌单和本地文件夹（可在资料库内按需隐藏单个歌单或整个平台）。
    scope: IS_ANDROID_WEBVIEW ? 'owned' : (getStoredString(SCOPE_KEY, 'liked') === 'owned' ? 'owned' : 'liked'),
    matchOnline: getStoredBoolean(MATCH_KEY, false),
    domesticNames: getStoredBoolean(NAMES_KEY, false),
    setPrefer: prefer => {
        setStoredString(PREFER_KEY, prefer);
        set({ prefer });
    },
    setOrder: order => {
        setStoredString(ORDER_KEY, JSON.stringify(order));
        set({ order });
    },
    setScope: scope => {
        setStoredString(SCOPE_KEY, scope);
        set({ scope });
    },
    setMatchOnline: matchOnline => {
        setStoredBoolean(MATCH_KEY, matchOnline);
        set({ matchOnline });
    },
    setDomesticNames: domesticNames => {
        setStoredBoolean(NAMES_KEY, domesticNames);
        set({ domesticNames });
    },
}));
