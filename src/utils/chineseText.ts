import * as OpenCC from 'opencc-js/t2cn';

// src/utils/chineseText.ts
// 繁体写法换成简体写法（逐字，不换词）。转换表载入一次，大家共用。

const toCn = OpenCC.Converter({ from: 't', to: 'cn' });

export const toSimplifiedChinese = (text: string): string => toCn(text);
