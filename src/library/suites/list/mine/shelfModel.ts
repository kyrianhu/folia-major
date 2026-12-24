import type { SongResult } from '../../../../types';

// src/library/suites/list/mine/shelfModel.ts
// 「我的喜欢」那一排的几个类型与常量：面板（ListLikedShelf）、平台小胶囊（ShelfSourceChips）、数据（useMineData）都用，
// 放在这里免得互相引用成环。

/** 选着「全部来源」时 selected 的值。 */
export const ALL_LIKED = '';

export type ShelfSource = { id: string; label: string; count: number; signedOut: boolean; isLoading: boolean };
export type ShelfItem = { id: string; song: SongResult; keys: readonly string[]; matches: (query: string) => boolean };
