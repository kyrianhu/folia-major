import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhCN from './locales/zh-CN.ts';
import { resolveMissingTranslation } from './missingTranslation';
import { isPerfCheckSurface } from '../utils/appSurface';

/*
 * Chinese fallback for keys the active locale does not contain.
 * Lazily flattened on first missing-key lookup instead of eagerly scanning 7900+ keys at module boot.
 */
export function flattenLocale(obj: Record<string, any>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {};
  const visit = (node: Record<string, any>, pathPrefix: string) => {
    for (const [key, value] of Object.entries(node)) {
      const path = pathPrefix ? `${pathPrefix}.${key}` : key;
      if (typeof value === 'object' && value !== null) {
        visit(value, path);
      } else {
        result[path] = String(value);
      }
    }
  };
  visit(obj, prefix);
  return result;
}

let cachedZhFallbacks: Record<string, string> | null = null;
const getZhFallbacks = (): Record<string, string> => {
  if (!cachedZhFallbacks) cachedZhFallbacks = flattenLocale(zhCN);
  return cachedZhFallbacks;
};

export type AppLanguagePreference = 'system' | 'en' | 'zh-CN' | 'zh-TW' | 'in' | 'vi';
type SupportedLanguage = Exclude<AppLanguagePreference, 'system'>;
export const APP_LANGUAGE_STORAGE_KEY = 'folia_app_language';

const loadedLocales = new Set<SupportedLanguage>(['zh-CN']);

/** 按需动态加载非默认语言包，冷启动只解析正在用的那一种。 */
const ensureLocaleLoaded = async (lang: SupportedLanguage): Promise<void> => {
  // 英文是繁中 / 印尼语 / 越南语缺词时的退路（fallbackLng），跟它们一起装上；只用简中的人不装。
  if (lang !== 'zh-CN' && lang !== 'en') await ensureLocaleLoaded('en');
  if (loadedLocales.has(lang)) return;
  let bundle: Record<string, unknown>;
  if (lang === 'en') bundle = (await import('./locales/en.ts')).default;
  else if (lang === 'zh-TW') bundle = (await import('virtual:folia-locale-zh-TW')).default;
  else if (lang === 'in') bundle = (await import('./locales/in.ts')).default;
  else bundle = (await import('./locales/vi.ts')).default;
  i18n.addResourceBundle(lang, 'translation', bundle, true, true);
  loadedLocales.add(lang);
};

export const isSupportedManualLanguage = (value: string | null | undefined): value is Exclude<AppLanguagePreference, 'system'> => (
  value === 'en' || value === 'zh-CN' || value === 'zh-TW' || value === 'in' || value === 'vi'
);

/*
 * A `zh` tag has to be split into Simplified and Traditional before it can be
 * matched to a bundle. Explicit script and region subtags win; only a bare `zh`
 * falls back to Simplified, so `zh-TW` / `zh-HK` / `zh-Hant` all land on the
 * traditional bundle while `zh-CN` / `zh-SG` / `zh` stay simplified.
 */
const normalizeChineseLanguage = (value: string): 'zh-CN' | 'zh-TW' => {
  const lowered = value.toLowerCase();
  const subtags = lowered.split('-').slice(1);

  if (subtags.some(tag => tag === 'hant' || tag === 'tw' || tag === 'hk' || tag === 'mo')) {
    return 'zh-TW';
  }

  return 'zh-CN';
};

const normalizeSupportedLanguage = (value: string | null | undefined): Exclude<AppLanguagePreference, 'system'> => {
  if (!value) {
    return 'en';
  }

  if (value === 'in' || value.toLowerCase().startsWith('id')) {
    return 'in';
  }

  if (value.toLowerCase() === 'vi' || value.toLowerCase().startsWith('vi-')) {
    return 'vi';
  }

  if (value.toLowerCase().startsWith('zh')) {
    return normalizeChineseLanguage(value);
  }

  return 'en';
};

export const readStoredAppLanguagePreference = (): AppLanguagePreference => {
  if (typeof window === 'undefined') {
    return 'system';
  }

  const saved = localStorage.getItem(APP_LANGUAGE_STORAGE_KEY);
  if (saved === 'system' || isSupportedManualLanguage(saved)) {
    return saved;
  }

  return 'system';
};

const initialLanguagePreference = readStoredAppLanguagePreference();

/*
 * The language detector used to cache whatever it resolved under `i18nextLng`, and that
 * cache outranked the system language on every later start, so "follow system" stuck on
 * the first language it ever saw. The preference has lived in folia_app_language since
 * 0af872ca and nothing reads the old key any more; drop the leftover.
 */
if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem('i18nextLng');
  } catch {
    // Storage can be unavailable (privacy mode); the stale key is harmless when ignored.
  }
}

const syncDocumentLanguage = (value: string | null | undefined) => {
  if (typeof document === 'undefined') {
    return;
  }

  document.documentElement.lang = normalizeSupportedLanguage(value);
};

/*
 * Startup and the Settings "follow system" switch both go through this, so a system
 * language maps to the same bundle either way (zh-HK -> zh-TW, id-ID -> in). Letting
 * i18next pick at startup used its own best match instead, which sent zh-HK to zh-CN
 * and id to en.
 */
const detectSystemLanguage = (): Exclude<AppLanguagePreference, 'system'> => (
  normalizeSupportedLanguage(typeof navigator !== 'undefined' ? (navigator.languages?.[0] ?? navigator.language) : 'en')
);

const initialResolvedLanguage: SupportedLanguage = initialLanguagePreference === 'system'
  ? detectSystemLanguage()
  : initialLanguagePreference;

i18n
  .use(initReactI18next)
  .init({
    resources: {
      'zh-CN': {
        translation: zhCN
      }
    },
    // 退路仍是英文（与懒加载之前一致）；英文包没装上时（只用简中），缺的词由下面的中文兜底补。
    fallbackLng: 'en',
    parseMissingKeyHandler: (key: string, defaultValue?: string): string => (
      resolveMissingTranslation(getZhFallbacks(), key, defaultValue)
    ),
    supportedLngs: ['en', 'zh-CN', 'zh-TW', 'in', 'vi'],
    lng: initialResolvedLanguage,
    interpolation: {
      escapeValue: false
    }
  });

/** 换到这个语言，不存成偏好（OBS 源按主窗口的语言走，自己没有设置）。 */
export const showLanguage = async (language: SupportedLanguage): Promise<void> => {
  await ensureLocaleLoaded(language);
  await i18n.changeLanguage(language);
};

/**
 * 起始语言的包装好并切过去之后才 resolve；首屏渲染等它（bootstrap.tsx），
 * 免得选了英文等语言的人启动时先看到一闪中文。简中不用等。
 */
export const initialLocaleReady: Promise<void> = initialResolvedLanguage === 'zh-CN'
  ? Promise.resolve()
  : ensureLocaleLoaded(initialResolvedLanguage)
    .then(() => i18n.changeLanguage(initialResolvedLanguage))
    .then(() => undefined, (error: unknown) => {
      console.warn('[i18n] Failed to load the starting language:', error);
    });

/*
 * The Electron main process keeps its own tiny locale table for the tray menu and
 * native dialogs, and only learns the language through this IPC call. Pushing on every
 * `languageChanged` plus once at startup means a `system` preference reaches the tray
 * too, instead of only manual switches made in Settings.
 */
const pushLocaleToMainProcess = (value: string | null | undefined) => {
  // The performance check's window only reads the language; the main window tells the main process.
  if (typeof window === 'undefined' || isPerfCheckSurface) {
    return;
  }

  void window.electron?.setAppLocale?.(normalizeSupportedLanguage(value));
};

i18n.on('languageChanged', lng => {
  syncDocumentLanguage(lng);
  pushLocaleToMainProcess(lng);
});

syncDocumentLanguage(i18n.resolvedLanguage ?? i18n.language);
pushLocaleToMainProcess(i18n.resolvedLanguage ?? i18n.language);

export const applyAppLanguagePreference = async (
  preference: AppLanguagePreference
): Promise<Exclude<AppLanguagePreference, 'system'>> => {
  if (typeof window !== 'undefined') {
    localStorage.setItem(APP_LANGUAGE_STORAGE_KEY, preference);
  }

  const nextLanguage = preference === 'system' ? detectSystemLanguage() : preference;
  await ensureLocaleLoaded(nextLanguage);
  await i18n.changeLanguage(nextLanguage);
  if (typeof window !== 'undefined') {
    await window.electron?.setAppLocale?.(nextLanguage);
  }
  return nextLanguage;
};

export default i18n;
