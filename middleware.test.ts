import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, middleware } from "./middleware";
import { locales } from "./i18n-config";

describe("locale middleware invocation boundary", () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

  it.each(locales)("does not invoke middleware for %s pages", (locale) => {
    for (const suffix of ["", "/", "/996", "/work-hours-calculator", "/missing"]) {
      expect(matches(`https://off.rainif.com/${locale}${suffix}`)).toBe(false);
    }
  });

  it.each(["/", "/?s=0900-1800", "/share?s=0900-1800&from=share", "/faq", "/996", "/xx/faq", "/english", "/en-US"])(
    "still negotiates language for %s", (path) => {
      expect(matches(`https://off.rainif.com${path}`)).toBe(true);
    }
  );

  it.each(locales)("invokes middleware only for %s share links with a shift", (locale) => {
    expect(matches(`https://off.rainif.com/${locale}?s=0900-1800&from=share`)).toBe(true);
    expect(matches(`https://off.rainif.com/${locale}/996?s=0900-1800`)).toBe(false);
  });

  it.each(["/.well-known/apple-app-site-association", "/og/share?s=0900-1800", "/api/e", "/_next/static/a.js", "/_next/image?url=x", "/static/a", "/licenses/LICENSE", "/showcase/demo.MP4", "/fonts/GeistVF.woff", "/icon-maskable-512x512.png", "/manifest.json?lang=de", "/locales/en/translation.json", "/ads.txt", "/sitemap-0.xml"])(
    "does not invoke middleware for resource %s", (path) => {
      expect(matches(`https://off.rainif.com${path}`)).toBe(false);
    }
  );
});

describe("locale redirect", () => {
  it("sends the root to the browser language, keeps the query and declares Vary", () => {
    const response = middleware(
      new NextRequest("https://off.rainif.com/?s=0900-1800&from=share", {
        headers: { "accept-language": "de-DE,de;q=0.9,en;q=0.8" },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://off.rainif.com/de?s=0900-1800&from=share"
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

describe("shared link previews", () => {
  it("rewrites a valid share or reply link to the shared page and keeps the query", () => {
    for (const q of ["?s=0900-1800&from=share", "?s=0900-1830&vs=0900-1800&from=reply"]) {
      const response = middleware(new NextRequest(`https://off.rainif.com/ja${q}`));
      expect(response.headers.get("x-middleware-rewrite")).toBe(`https://off.rainif.com/ja/shared${q}`);
    }
  });

  it("leaves invalid or unmarked links on the static page", () => {
    for (const q of ["?s=2500-1800&from=share", "?s=0900-1800", "?s=0900-1800&from=calculator"]) {
      const response = middleware(new NextRequest(`https://off.rainif.com/ja${q}`));
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
  });
});

describe("share path", () => {
  it("sends /share to the browser language's share page and keeps every parameter", () => {
    for (const path of ["/share"]) {
      const response = middleware(
        new NextRequest(`https://off.rainif.com${path}?s=0900-1830&vs=0900-1800&from=reply&utm_source=share`, {
          headers: { "accept-language": "ja,en;q=0.8" },
        })
      );
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "https://off.rainif.com/ja/share?s=0900-1830&vs=0900-1800&from=reply&utm_source=share"
      );
    }
  });

  it("keeps root ?s= links on the language root", () => {
    const response = middleware(
      new NextRequest("https://off.rainif.com/?s=0900-1800&from=share", { headers: { "accept-language": "ko" } })
    );
    expect(response.headers.get("location")).toBe("https://off.rainif.com/ko?s=0900-1800&from=share");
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
