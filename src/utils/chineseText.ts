// src/utils/chineseText.ts
// 繁体写法换成简体写法（逐字，不换词）。转换表在 matchSimilarity.ts 里载入一次，大家共用。

export { traditionalToSimplified as toSimplifiedChinese } from './lyrics/matchSimilarity';
