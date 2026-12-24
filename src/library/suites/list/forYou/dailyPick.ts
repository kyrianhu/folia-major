// src/library/suites/list/forYou/dailyPick.ts
// 主页「我的喜欢」每天换一批：同一天、同一批的先后总是一样，过了零点或点「换一批」就换。

export const localDayKey = (now = new Date()): string => (
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
);

/** FNV-1a。 */
const hashOf = (text: string): number => {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
};

/** 按 seed 定下的先后重排；不改原来的数组。 */
export const pickBySeed = <T extends { id: string }>(items: readonly T[], seed: string): T[] => (
    items
        .map(item => ({ item, at: hashOf(`${seed}:${item.id}`) }))
        .sort((left, right) => left.at - right.at)
        .map(entry => entry.item)
);
