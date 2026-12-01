const fs = require('fs');
const path = require('path');

// electron/portableData.cjs
// Windows 便携版：程序在 <便携文件夹>/app/，资料（设置、登录、缓存、模组）放它旁边的 <便携文件夹>/data/，跟着文件夹走，
// 不写进 %APPDATA%，也不和装着的 Folia 共用。认不认得出是便携版，看 exe 旁边有没有标记文件（便携包解开时写上）。
// 安装版没有这个文件，什么都不发生。要在任何读 userData 的代码之前调：单实例锁、设置、模组都按 userData 走。

const PORTABLE_MARKER = 'folia-portable';
const PORTABLE_DATA_DIR = 'data';

/** 便携版的资料夹；不是便携版时是 null。 */
function resolvePortableDataDir({ platform = process.platform, isPackaged, execPath = process.execPath, existsSync = fs.existsSync }) {
    if (platform !== 'win32' || !isPackaged) return null;
    const { dirname, join } = path.win32;
    const appDir = dirname(execPath);
    return existsSync(join(appDir, PORTABLE_MARKER)) ? join(dirname(appDir), PORTABLE_DATA_DIR) : null;
}

/**
 * 便携版就把 userData 指到它自己的资料夹。答是不是便携版；资料夹建不出来（只读的盘）时照旧用系统的，仍是便携版
 * （不走自动更新：更新器装的是官方安装版）。
 */
function applyPortableData(app, options = {}) {
    const { mkdirSync = fs.mkdirSync, warn = console.warn } = options;
    const dataDir = resolvePortableDataDir({ isPackaged: app.isPackaged, ...options });
    if (dataDir === null) return false;
    try {
        mkdirSync(dataDir, { recursive: true });
        app.setPath('userData', dataDir);
    } catch (error) {
        warn('[Portable] The data folder beside the app cannot be used, falling back to the profile folder', error);
    }
    return true;
}

module.exports = { PORTABLE_MARKER, applyPortableData, resolvePortableDataDir };
