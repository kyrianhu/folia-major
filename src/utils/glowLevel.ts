// src/utils/glowLevel.ts
// 字的光晕画几成（画质细项的「辉光」）。直接画光的样式（wordGlow.ts、环线）每次画的时候来读，不订阅 store，
// 和辉光模糊量化（glowBlurQuantize.ts）一样放在模块里。1 是原样。

let factor = 1;

export const glowFactor = (): number => factor;

export const setGlowFactor = (next: number): void => {
    factor = Number.isFinite(next) && next >= 0 ? next : 1;
};
