import { readStoredString, setStoredString } from '../stores/storagePrimitives';
import { OVO_SETTING_DEFAULTS } from './ovoSettingDefaults';

// src/services/buildSettingDefaults.ts
// 自己打包的人可以给设置换一套起点：构建变量 VITE_SETTING_DEFAULTS 是一段 JSON（存储键 → 字符串），这台机器上还没存过的键
// 启动时先写上；存过的一概不动，用的人之后改的照旧算数。官方构建不设它，什么都不发生。
// 各个 store 在模块载入时就读存储，所以要排在入口的第一个 import。

type SettingStorage = { read: (key: string) => string | null; write: (key: string, value: string) => void };

/** 写上还没存过的默认值，回写了哪些键。认不出的 JSON、不是字符串的值都跳过。 */
export const seedBuildSettingDefaults = (raw: string | undefined, storage: SettingStorage): string[] => {
    if (!raw) return [];
    let defaults: unknown;
    try {
        defaults = JSON.parse(raw);
    } catch {
        console.warn('[BuildDefaults] VITE_SETTING_DEFAULTS is not JSON');
        return [];
    }
    if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) return [];
    const written: string[] = [];
    for (const [key, value] of Object.entries(defaults)) {
        if (typeof value !== 'string' || storage.read(key) !== null) continue;
        storage.write(key, value);
        written.push(key);
    }
    return written;
};

const settingStorage: SettingStorage = { read: readStoredString, write: setStoredString };

// 构建变量给的先写（自己打包的人说了算），再补上 Folia ovO 的设置起点（ovoSettingDefaults）里还没存过的键。
seedBuildSettingDefaults(import.meta.env.VITE_SETTING_DEFAULTS as string | undefined, settingStorage);
seedBuildSettingDefaults(JSON.stringify(OVO_SETTING_DEFAULTS), settingStorage);
