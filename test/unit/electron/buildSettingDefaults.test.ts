import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// test/unit/electron/buildSettingDefaults.test.ts
// 打包时给主进程设置换起点：读不到、写坏了都退回代码里的默认值。
const require = createRequire(import.meta.url);
const { buildDefaultBoolean, readBuildDefaults } = require('../../../electron/buildSettingDefaults.cjs');

describe('main-process build setting defaults', () => {
    it('reads the packaged defaults and ignores anything malformed', () => {
        expect(readBuildDefaults('/app', () => ({ foliaSettingDefaults: { A: true } }))).toEqual({ A: true });
        expect(readBuildDefaults('/app', () => ({}))).toEqual({});
        expect(readBuildDefaults('/app', () => ({ foliaSettingDefaults: ['A'] }))).toEqual({});
        expect(readBuildDefaults('/app', () => { throw new Error('missing'); })).toEqual({});
    });

    it('takes booleans and their command-line spelling, and nothing else', () => {
        expect(buildDefaultBoolean({ A: true }, 'A', false)).toBe(true);
        expect(buildDefaultBoolean({ A: 'false' }, 'A', true)).toBe(false);
        expect(buildDefaultBoolean({ A: 1 }, 'A', false)).toBe(false);
        expect(buildDefaultBoolean({}, 'A', true)).toBe(true);
    });
});
