import { siteConfig } from "@/config/site";
import { defaultLocale, getBaseLanguage, locales, type Locale } from "@/i18n-config";
import {
  contentSlugs,
  resolveContentLocale,
  type ContentSlug,
} from "@/lib/content-locales";

export function isContentSlug(slug: string): slug is ContentSlug {
  return (contentSlugs as readonly string[]).includes(slug);
}

export function officialHomeUrl(lang: string): string {
  // Hall pages exist for every UI locale (`/ja`, `/zh-TW`, …).
  return `${siteConfig.officialSiteUrl}/${lang}`;
}

export function officialPageUrl(lang: string, slug: ContentSlug): string {
  // Every official page exists in all UI locales; unknown tags fall back.
  const uiLocale = getBaseLanguage(lang);
  const locale = locales.includes(uiLocale as Locale) ? uiLocale : resolveContentLocale(lang);
  return `${siteConfig.officialSiteUrl}/${locale}/${slug}`;
}

export function webAppPageUrl(lang: string, path = ""): string {
  const suffix = path ? `/${path}` : "";
  return `${siteConfig.webAppUrl}/${lang}${suffix}`;
}

/**
 * 按浏览器语言跳转的首页。middleware 把 `/` 307 到 `/{lang}`（保留查询串），
 * 这正是 Google 文档里 hreflang x-default 的典型用法：没有匹配语言的访客
 * 从这里进入，由服务器挑语言。
 */
export function webAppRootUrl(): string {
  return `${siteConfig.webAppUrl}/`;
}

/**
 * HTML 与 sitemap 共用的 hreflang 表。
 *
 * - 首页（无 path）：x-default 指向会按语言跳转的 `/`。此前指向 `/en`，
 *   结果 `/` 被当作一个独立的英文页收录，和 `/en` 分走了英文信号
 *   （见 plans/Web/001-seo-search-growth.md §7-2）。
 * - 其他页（预设页、工时计算器）：`/{path}` 没有对应的按语言跳转页，
 *   x-default 仍落在 `/en/{path}`。
 */
export function webAppAlternates(
  langs: readonly string[],
  path = ""
): Record<string, string> {
  return {
    ...Object.fromEntries(
      langs.map((lang) => [lang, webAppPageUrl(lang, path)])
    ),
    "x-default": path ? webAppPageUrl(defaultLocale, path) : webAppRootUrl(),
  };
}

/**
 * Download page URL with `?from=web` for cross-site attribution.
 * The website counts `s:<date>:download_from_web` when it sees this parameter.
 */
export function officialDownloadUrlFromWeb(lang: string): string {
  return `${officialPageUrl(lang, "download")}?from=web`;
}

/**
 * App Store provider token for campaign links. App Store Connect issues it;
 * empty until it is filled in, and an empty token is left out of the link.
 */
export const APP_STORE_PROVIDER_TOKEN = "";

/** The campaign a share landing's App Store link reports in App Analytics. */
export type AppStoreShareCampaign = "share-landing" | "share-reply" | "share-plan";

/**
 * App Store product page with an App Analytics campaign (`ct`). The link
 * carries only the campaign name, never shift, salary or visitor data.
 */
export function appStoreCampaignUrl(campaign: AppStoreShareCampaign): string {
  const url = new URL(`https://apps.apple.com/app/id${siteConfig.appStoreId}`);
  if (APP_STORE_PROVIDER_TOKEN) url.searchParams.set("pt", APP_STORE_PROVIDER_TOKEN);
  url.searchParams.set("ct", campaign);
  url.searchParams.set("mt", "8");
  return url.toString();
}
