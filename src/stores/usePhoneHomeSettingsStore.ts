import { create } from 'zustand';
import { getStoredString, setStoredString } from './storagePrimitives';

// src/stores/usePhoneHomeSettingsStore.ts
// 主页（手机首屏）相关偏好设置：目前包含「我的喜欢」大封面轮播自动右划间隔（秒，0 表示关闭，默认 5 秒）。

export const PHONE_HOME_LIKED_AUTO_SCROLL_KEY = 'phone_home_liked_auto_scroll_sec';
export const DEFAULT_PHONE_HOME_LIKED_AUTO_SCROLL_SEC = 5;
export const PHONE_HOME_LIKED_AUTO_SCROLL_OPTIONS = [0, 3, 5, 8, 10, 15] as const;

export type PhoneHomeLikedAutoScrollSeconds = (typeof PHONE_HOME_LIKED_AUTO_SCROLL_OPTIONS)[number];

const normalizeAutoScrollSeconds = (raw: string): PhoneHomeLikedAutoScrollSeconds => {
    if (raw.trim() === '') return DEFAULT_PHONE_HOME_LIKED_AUTO_SCROLL_SEC;
    const parsed = Number(raw);
    if (PHONE_HOME_LIKED_AUTO_SCROLL_OPTIONS.includes(parsed as PhoneHomeLikedAutoScrollSeconds)) {
        return parsed as PhoneHomeLikedAutoScrollSeconds;
    }
    return DEFAULT_PHONE_HOME_LIKED_AUTO_SCROLL_SEC;
};

type PhoneHomeSettingsState = {
    /** 主页「我的喜欢」卡片自动向右划动间隔（秒）；0 表示关闭自动划动，默认 5 秒。 */
    likedAutoScrollSeconds: PhoneHomeLikedAutoScrollSeconds;
    setLikedAutoScrollSeconds: (seconds: PhoneHomeLikedAutoScrollSeconds) => void;
};

export const usePhoneHomeSettingsStore = create<PhoneHomeSettingsState>((set, get) => ({
    likedAutoScrollSeconds: normalizeAutoScrollSeconds(getStoredString(PHONE_HOME_LIKED_AUTO_SCROLL_KEY, '')),
    setLikedAutoScrollSeconds: (seconds) => {
        const next = normalizeAutoScrollSeconds(String(seconds));
        if (get().likedAutoScrollSeconds === next) return;
        setStoredString(PHONE_HOME_LIKED_AUTO_SCROLL_KEY, String(next));
        set({ likedAutoScrollSeconds: next });
    },
}));
