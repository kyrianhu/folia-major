import { useLibrarySuiteStore } from '../../library/core/suite/useLibrarySuiteStore';
import { getLibrarySuite, resolveActiveLibrarySuiteId } from '../../library/registry';

// src/components/docked-player/dockedPlayerLayout.ts
// 首页这一层画停靠播放条还是浮动胶囊：看生效的资料库界面声明了哪种（manifest 的 playerBar）。

export const DOCKED_PLAYER_HEIGHT = 76;
export const DOCKED_PLAYER_HEIGHT_VAR = '--docked-player-height';

export const useUsesDockedPlayerBar = (): boolean => (
    useLibrarySuiteStore(state => getLibrarySuite(resolveActiveLibrarySuiteId(state.suite))?.playerBar === 'docked')
);
