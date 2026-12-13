export const defaultLocale = "en";
export const desktopLanguageStorageKey = "desktopPreferredLanguage";

// 支持的语言列表
export const locales = [
  "en",
  "zh-CN",
  "zh-TW",
  "zh-HK",
  "ja",
  "ko",
  "fr",
  "de",
  "es",
  "it",
  "pt",
  "ru",
  "hi-IN",
  "mr-IN",
  "tr",
  "ar",
  "th",
  "id",
  "vi",
] as const;

export type Locale = (typeof locales)[number];

// 从右向左书写的语言，用于服务端渲染 <html dir>
const rtlLocales = new Set<string>(["ar"]);

export function getTextDirection(lang: string): "ltr" | "rtl" {
  return rtlLocales.has(lang) ? "rtl" : "ltr";
}

// 语言代码映射
export const languageMapping: Record<string, Locale> = {
  zh: "zh-CN",
  "zh-Hans": "zh-CN",
  "zh-Hans-CN": "zh-CN",
  "zh-Hans-SG": "zh-CN",
  "zh-Hans-HK": "zh-CN",
  "zh-Hans-MO": "zh-CN",
  "zh-SG": "zh-CN",
  "zh-Hant": "zh-TW",
  "zh-Hant-TW": "zh-TW",
  "zh-Hant-HK": "zh-HK",
  "zh-Hant-MO": "zh-HK",
  "zh-HK": "zh-HK",
  "zh-MO": "zh-HK",
  mr: "mr-IN",
  hi: "hi-IN",
};

// 语言名称映射
export const languageNames: { [key: string]: string } = {
  ar: "العربية",
  de: "Deutsch",
  en: "English",
  es: "Español",
  fr: "Français",
  "hi-IN": "हिन्दी",
  id: "Bahasa Indonesia",
  it: "Italiano",
  ja: "日本語",
  ko: "한국어",
  "mr-IN": "मराठी",
  pt: "Português",
  ru: "Русский",
  th: "ไทย",
  tr: "Türkçe",
  vi: "Tiếng Việt",
  "zh-CN": "简体中文",
  "zh-HK": "繁體中文（香港）",
  "zh-TW": "繁體中文（台灣）"
};

// 浏览器的语言标签不区分大小写，链接仍使用官网的标准拼写。
const localeByTag = new Map<string, Locale>();
for (const [tag, locale] of Object.entries(languageMapping)) {
  localeByTag.set(tag.toLowerCase(), locale);
}
for (const locale of locales) localeByTag.set(locale.toLowerCase(), locale);

export function getBaseLanguage(lang: string): string {
  // 优先匹配完整语言码，避免 zh-TW 先被简化成 zh 再映射到 zh-CN。
  const tag = lang.toLowerCase();
  return localeByTag.get(tag) ?? localeByTag.get(tag.split("-")[0]) ?? lang;
}
