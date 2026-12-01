import { describe, expect, it, vi } from 'vitest';
import { applyPortableData, resolvePortableDataDir } from '../../../electron/portableData.cjs';

// test/unit/electron/portableData.test.ts
// Windows 便携版的资料夹：只有打包的 Windows 版、exe 旁边有标记文件时才换，换到程序夹旁边的 data。

const EXE = 'D:\\音乐\\Folia ovO\\app\\Folia ovO.exe';
const DATA = 'D:\\音乐\\Folia ovO\\data';
const marked = (file: unknown): boolean => file === 'D:\\音乐\\Folia ovO\\app\\folia-portable';

const setup = ({ existsSync = marked, mkdirSync = vi.fn() }: { existsSync?: typeof marked; mkdirSync?: ReturnType<typeof vi.fn> } = {}) => {
    const app = { isPackaged: true, setPath: vi.fn() };
    const portable = applyPortableData(app, { platform: 'win32', execPath: EXE, existsSync, mkdirSync, warn: () => {} } as never);
    return { app, portable, mkdirSync };
};

describe('resolvePortableDataDir', () => {
    it('is the data folder beside the program folder', () => {
        expect(resolvePortableDataDir({ platform: 'win32', isPackaged: true, execPath: EXE, existsSync: marked })).toBe(DATA);
    });

    it('is nothing for an installed app, a development run or another system', () => {
        const base = { platform: 'win32' as const, isPackaged: true, execPath: EXE, existsSync: marked };
        expect(resolvePortableDataDir({ ...base, existsSync: () => false })).toBeNull();
        expect(resolvePortableDataDir({ ...base, isPackaged: false })).toBeNull();
        expect(resolvePortableDataDir({ ...base, platform: 'darwin' })).toBeNull();
    });
});

describe('applyPortableData', () => {
    it('makes the folder and keeps everything in it', () => {
        const { app, portable, mkdirSync } = setup();
        expect(portable).toBe(true);
        expect(mkdirSync).toHaveBeenCalledWith(DATA, { recursive: true });
        expect(app.setPath).toHaveBeenCalledWith('userData', DATA);
    });

    it('leaves an installed app alone', () => {
        const { app, portable, mkdirSync } = setup({ existsSync: () => false });
        expect(portable).toBe(false);
        expect(mkdirSync).not.toHaveBeenCalled();
        expect(app.setPath).not.toHaveBeenCalled();
    });

    it('is still portable where the folder cannot be made, with the data in the profile', () => {
        const { app, portable } = setup({ mkdirSync: vi.fn(() => { throw new Error('EROFS'); }) });
        expect(portable).toBe(true);
        expect(app.setPath).not.toHaveBeenCalled();
    });
});
