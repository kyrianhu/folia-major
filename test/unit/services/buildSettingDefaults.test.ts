import { describe, expect, it, vi } from 'vitest';
import { seedBuildSettingDefaults } from '@/services/buildSettingDefaults';

// test/unit/services/buildSettingDefaults.test.ts
// 构建给的设置起点：只写还没存过的键，认不出的一概跳过。

const makeStorage = (initial: Record<string, string> = {}) => {
    const values = new Map(Object.entries(initial));
    return { values, read: (key: string) => values.get(key) ?? null, write: (key: string, value: string) => { values.set(key, value); } };
};

describe('seedBuildSettingDefaults', () => {
    it('writes what is not stored yet and leaves what is', () => {
        const storage = makeStorage({ a: 'mine' });
        expect(seedBuildSettingDefaults('{"a":"theirs","b":"1","c":2,"d":null}', storage)).toEqual(['b']);
        expect(Object.fromEntries(storage.values)).toEqual({ a: 'mine', b: '1' });
    });

    it('does nothing without a value, or with one that is no JSON object', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const storage = makeStorage();
        for (const raw of [undefined, '', 'nope', '[]', '3', 'null']) expect(seedBuildSettingDefaults(raw, storage)).toEqual([]);
        expect(storage.values.size).toBe(0);
        warn.mockRestore();
    });
});
