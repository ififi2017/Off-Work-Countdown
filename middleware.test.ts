import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { SHARE_REDIRECT_STATUS, config, middleware } from "./middleware";
import { locales } from "./i18n-config";

describe("locale middleware invocation boundary", () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

  it.each(locales)("does not invoke middleware for %s pages", (locale) => {
    for (const suffix of ["", "/", "/996", "/work-hours-calculator", "/missing"]) {
      expect(matches(`https://off.rainif.com/${locale}${suffix}`)).toBe(false);
    }
  });

  it.each(["/", "/?s=0900-1800", "/faq", "/996", "/xx/faq", "/english", "/en-US"])(
    "still negotiates language for %s", (path) => {
      expect(matches(`https://off.rainif.com${path}`)).toBe(true);
    }
  );

  it.each(locales)("invokes middleware only for %s share links", (locale) => {
    expect(matches(`https://off.rainif.com/${locale}?s=0900-1800&from=share`)).toBe(true);
    expect(matches(`https://off.rainif.com/${locale}?from=share-plan`)).toBe(true);
    expect(matches(`https://off.rainif.com/${locale}?s=0900-1800`)).toBe(false);
    expect(matches(`https://off.rainif.com/${locale}/996?s=0900-1800&from=share`)).toBe(false);
  });

  it.each(["/.well-known/apple-app-site-association", "/og/share?s=0900-1800", "/api/e", "/_next/static/a.js", "/_next/image?url=x", "/static/a", "/licenses/LICENSE", "/showcase/demo.MP4", "/fonts/GeistVF.woff", "/icon-maskable-512x512.png", "/manifest.json?lang=de", "/locales/en/translation.json", "/ads.txt", "/sitemap-0.xml"])(
    "does not invoke middleware for resource %s", (path) => {
      expect(matches(`https://off.rainif.com${path}`)).toBe(false);
    }
  );
});

describe("locale redirect", () => {
  it("keeps the browser's UI language on the way to a localized download", () => {
    for (const locale of locales) {
      const response = middleware(new NextRequest("https://off.rainif.com/download?from=web", {
        headers: { "accept-language": locale },
      }));
      expect(response.headers.get("location"), locale).toBe(
        `https://off.rainif.com/${locale}/download?from=web`
      );
    }
  });

  it("respects a saved Traditional Chinese choice over the browser language", () => {
    const response = middleware(new NextRequest("https://off.rainif.com/download", {
      headers: { cookie: "i18nextLng=zh-TW", "accept-language": "en" },
    }));
    expect(response.headers.get("location")).toBe("https://off.rainif.com/zh-TW/download");
  });

  it.each([
    ["zh-tw", "zh-TW"],
    ["zh-hant-hk", "zh-HK"],
    ["ZH-Hans-SG", "zh-CN"],
    ["KO-kr", "ko"],
  ])("normalizes the browser language %s for download links", (tag, locale) => {
    const response = middleware(new NextRequest("https://off.rainif.com/download", {
      headers: { "accept-language": `${tag},en;q=0.6` },
    }));
    expect(response.headers.get("location")).toBe(`https://off.rainif.com/${locale}/download`);
  });

  it("sends the root to the browser language, keeps the query and declares Vary", () => {
    const response = middleware(
      new NextRequest("https://off.rainif.com/?s=0900-1800&utm_source=x", {
        headers: { "accept-language": "de-DE,de;q=0.9,en;q=0.8" },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://off.rainif.com/de?s=0900-1800&utm_source=x"
    );
    expect(response.headers.get("vary")).toBe("Accept-Language, Cookie");
  });

  it("leaves localized pages alone", () => {
    const response = middleware(
      new NextRequest("https://off.rainif.com/ko/work-hours-calculator")
    );
    expect(response.headers.get("location")).toBeNull();
  });

  it.each(["LICENSE", "LICENSES/MIT-legacy.txt", "source.txt"])(
    "serves the packaged licensing resource %s without a locale redirect",
    (file) => {
      const response = middleware(new NextRequest(`https://off.rainif.com/licenses/${file}`, {
        headers: { "accept-language": "zh-CN" },
      }));
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
  );

});

describe("old share links move to DoneAt 4.0 for the web", () => {
  const at = (path: string) => middleware(new NextRequest(`https://off.rainif.com${path}`, {
    headers: { "accept-language": "ja" },
  }));

  it("starts as a temporary redirect, switched to 308 in one place", () => {
    expect(SHARE_REDIRECT_STATUS).toBe(302);
  });

  it.each([
    ["a share with a valid s", "?s=0900-1800&from=share&utm_source=share&utm_medium=text"],
    ["a reply with vs", "?s=0900-1830&vs=0900-1800&from=reply"],
    ["a group with g", "?g=0900-1800,1000-1900,0800-1700&from=share"],
    ["a leave plan, with no shift", "?from=share-plan"],
  ])("sends %s to web.doneat.app/share with the whole query", (_, q) => {
    for (const path of ["/", "/ja", "/zh-TW"]) {
      const response = at(`${path}${q}`);
      expect(response.status).toBe(SHARE_REDIRECT_STATUS);
      expect(response.headers.get("location")).toBe(`https://web.doneat.app/share${q}`);
    }
  });

  it.each([
    ["an invalid s", "?s=2500-1800&from=share"],
    ["a shift with no from", "?s=0900-1800"],
    ["an unknown from", "?s=0900-1800&from=calculator"],
    ["a group past 24", `?g=${Array(25).fill("0900-1800").join(",")}&from=share`],
  ])("keeps %s on this site", (_, q) => {
    expect(at(`/ja${q}`).headers.get("location")).toBeNull();
    expect(at(`/${q}`).headers.get("location")).toBe(`https://off.rainif.com/ja${q}`);
  });

  it("moves only the home page: other pages with a share query stay", () => {
    expect(at("/ja/996?s=0900-1800&from=share").headers.get("location")).toBeNull();
  });
});

describe("site association file", () => {
  it("is served as-is: no locale redirect for /.well-known/", () => {
    for (const path of ["/.well-known/apple-app-site-association", "/.well-known/assetlinks.json"]) {
      const response = middleware(new NextRequest(`https://off.rainif.com${path}`, {
        headers: { "accept-language": "zh-CN" },
      }));
      expect(response.status).not.toBe(307);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
  });
});
