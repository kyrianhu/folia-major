import { create } from 'zustand';
import { getStoredString, setStoredString } from './storagePrimitives';

// src/stores/useHiddenLibraryPlatformsStore.ts
// 资料库按平台临时隐藏歌曲与歌单：允许保持登录状态，同时暂时在主页与资料库中不展示该平台的歌曲。

const HIDDEN_PLATFORMS_KEY = 'folia_hidden_library_platforms';

const readHiddenPlatforms = (): string[] => {
    try {
        const parsed: unknown = JSON.parse(getStoredString(HIDDEN_PLATFORMS_KEY, '[]'));
        return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
    } catch {
        return [];
    }
};

type HiddenLibraryPlatformsState = {
    hiddenProviders: string[];
    isPlatformHidden: (providerId: string) => boolean;
    setPlatformHidden: (providerId: string, hidden: boolean) => void;
    togglePlatformHidden: (providerId: string) => void;
};

export const useHiddenLibraryPlatformsStore = create<HiddenLibraryPlatformsState>((set, get) => ({
    hiddenProviders: readHiddenPlatforms(),
    isPlatformHidden: providerId => get().hiddenProviders.includes(providerId),
    setPlatformHidden: (providerId, hidden) => {
        const current = get().hiddenProviders;
        const exists = current.includes(providerId);
        if (hidden === exists) return;
        const next = hidden ? [...current, providerId] : current.filter(id => id !== providerId);
        setStoredString(HIDDEN_PLATFORMS_KEY, JSON.stringify(next));
        set({ hiddenProviders: next });
    },
    togglePlatformHidden: providerId => {
        const exists = get().hiddenProviders.includes(providerId);
        get().setPlatformHidden(providerId, !exists);
    },
}));
