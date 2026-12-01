const path = require('path');

// 自己打包的人可以给主进程的设置换一套起点：安装包 package.json 里的 foliaSettingDefaults（打包时用
// electron-builder 的 extraMetadata 写进去）。存过的设置一概不受影响；官方安装包没有这一项，起点就是代码里写的。
// 渲染层的同一件事见 src/services/buildSettingDefaults.ts。
function readBuildDefaults(appPath, load = require) {
    try {
        const defaults = load(path.join(appPath, 'package.json')).foliaSettingDefaults;
        return defaults && typeof defaults === 'object' && !Array.isArray(defaults) ? defaults : {};
    } catch {
        return {};
    }
}

/** 一个开关的起点：打包时给了就用它的，否则用代码里的。命令行写进去的 true 可能是字符串。 */
function buildDefaultBoolean(defaults, key, fallback) {
    const value = defaults[key];
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return fallback;
}

module.exports = { readBuildDefaults, buildDefaultBoolean };
