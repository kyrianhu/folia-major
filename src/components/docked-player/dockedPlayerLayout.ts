import { useSyncExternalStore } from 'react';
import { useLibrarySuiteStore } from '../../library/core/suite/useLibrarySuiteStore';
import { getLibrarySuite, resolveActiveLibrarySuiteId } from '../../library/registry';

// src/components/docked-player/dockedPlayerLayout.ts
// 首页这一层画停靠播放条还是浮动胶囊：看生效的资料库界面声明了哪种（manifest 的 playerBar）。
// 窄于 640px（手机）时播放条换成浮着的迷你条，停在资料库界面的页签胶囊上面（--list-tabbar-height 是胶囊连上下空隙）。

export const DOCKED_PLAYER_HEIGHT = 76;
export const DOCKED_PLAYER_HEIGHT_VAR = '--docked-player-height';
export const DOCKED_PLAYER_PHONE_HEIGHT = 60;
/** 播放条底边：手机上让开资料库界面的底部页签，没有页签时贴底。 */
export const DOCKED_PLAYER_BOTTOM = 'var(--list-tabbar-height, 0px)';

const PHONE_QUERY = '(max-width: 639.98px)';
const subscribePhone = (onChange: () => void): (() => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
    const query = window.matchMedia(PHONE_QUERY);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
};
const readPhone = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;

/** 是否按手机画（和列表界面的手机排法同一个断点）。 */
export const useDockedPlayerPhone = (): boolean => useSyncExternalStore(subscribePhone, readPhone, () => false);

export const useUsesDockedPlayerBar = (): boolean => (
    useLibrarySuiteStore(state => getLibrarySuite(resolveActiveLibrarySuiteId(state.suite))?.playerBar === 'docked')
);
