// src/utils/commandPaletteOpen.ts
// 命令面板（包括播放队列）开没开着：它盖在别的页面上，开着时 Esc 归它，底下的页面不跟着关。
// 面板的按键监听比底下的页面后挂，靠事件的先后分不开，所以看它画没画出来。

export const isCommandPaletteOnScreen = (): boolean => (
    typeof document !== 'undefined' && document.querySelector('[data-testid="command-palette-panel"]') !== null
);
