import { describe, expect, it } from "vitest";
import { siteConfig } from "@/config/site";
import { locales } from "@/i18n-config";
import { contentSlugs, presetLocales } from "@/lib/content-locales";
import {
  appStoreCampaignUrl,
  officialDownloadUrlFromWeb,
  officialHomeUrl,
  officialPageUrl,
  webAppAlternates,
  webAppPageUrl,
} from "./site-urls";

describe("site URLs", () => {
  it("keeps the web app on off.rainif.com", () => {
    expect(siteConfig.webAppUrl).toBe("https://off.rainif.com");
    expect(webAppPageUrl("ja")).toBe("https://off.rainif.com/ja");
    expect(webAppPageUrl("en", "996")).toBe("https://off.rainif.com/en/996");
  });

  it("maps hall home links onto the matching doneat.app locale", () => {
    expect(officialHomeUrl("zh-TW")).toBe("https://doneat.app/zh-TW");
    expect(officialHomeUrl("ja")).toBe("https://doneat.app/ja");
  });

  it("keeps every download link in the UI language, with attribution only on Web referrals", () => {
    for (const lang of locales) {
      const download = `https://doneat.app/${lang}/download`;
      expect(officialPageUrl(lang, "download")).toBe(download);
      expect(officialDownloadUrlFromWeb(lang)).toBe(`${download}?from=web`);
    }
    expect(officialDownloadUrlFromWeb("zh-Hant-TW")).toBe("https://doneat.app/zh-TW/download?from=web");
    expect(officialDownloadUrlFromWeb("ko-KR")).toBe("https://doneat.app/ko/download?from=web");
    expect(officialPageUrl("unknown", "download")).toBe("https://doneat.app/en/download");
  });

  it("keeps every official page in the UI language", () => {
    for (const lang of locales) {
      for (const slug of contentSlugs) {
        expect(officialPageUrl(lang, slug)).toBe(`https://doneat.app/${lang}/${slug}`);
      }
    }
    expect(officialPageUrl("zh-Hant-TW", "privacy")).toBe("https://doneat.app/zh-TW/privacy");
  });

  it("falls back to a language the official site has", () => {
    expect(officialPageUrl("unknown", "faq")).toBe("https://doneat.app/en/faq");
    expect(officialPageUrl("nl", "about")).toBe("https://doneat.app/en/about");
  });

  it("points the home x-default at the language-redirecting root, other pages at /en", () => {
    const hall = webAppAlternates(locales);
    expect(hall.en).toBe("https://off.rainif.com/en");
    expect(hall.ja).toBe("https://off.rainif.com/ja");
    expect(hall["x-default"]).toBe("https://off.rainif.com/");

    const preset = webAppAlternates(presetLocales, "996");
    expect(preset["zh-CN"]).toBe("https://off.rainif.com/zh-CN/996");
    expect(preset["ja"]).toBe("https://off.rainif.com/ja/996");
    expect(preset["x-default"]).toBe("https://off.rainif.com/en/996");
  });

  it("tags App Store links from share landings with only a campaign", () => {
    for (const ct of ["share-landing", "share-reply", "share-plan"] as const) {
      const url = new URL(appStoreCampaignUrl(ct));
      expect(url.origin + url.pathname).toBe("https://apps.apple.com/app/id6802803318");
      expect(url.searchParams.get("ct")).toBe(ct);
      expect(url.searchParams.has("s")).toBe(false);
    }
  });
});
