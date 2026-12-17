import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { locales, defaultLocale, getBaseLanguage, Locale } from "./i18n-config";
import { parseShareParams } from "./lib/share";
import { siteConfig } from "./config/site";

/**
 * How old share links leave for DoneAt 4.0 for the web. Permanent since the
 * move held for a week as a 302. Browsers may keep a 308 for good, so the
 * share landing has to go on reading every link sent there.
 */
export const SHARE_REDIRECT_STATUS = 308;

/**
 * A share link on this site (`/` or `/{lang}`, with `?s=…&from=share|reply`,
 * a `g` group or `from=share-plan`) now opens on web.doneat.app/share, with
 * the whole query kept. Only links the share landing can read move, by the
 * same rules (lib/share parseShareParams); an invalid one stays here and
 * opens this site's own page.
 */
function shareRedirect(request: NextRequest): NextResponse | null {
  const { pathname, search } = request.nextUrl;
  const lang = pathname.replace(/^\/|\/$/g, "");
  if (lang && !locales.includes(lang as Locale)) return null;
  const { from, shift, group } = parseShareParams(search);
  const readable = from === "share-plan" || ((from === "share" || from === "reply") && (shift !== null || group !== null));
  if (!readable) return null;
  return NextResponse.redirect(`${siteConfig.shareUrl}${search}`, SHARE_REDIRECT_STATUS);
}

// 获取用户首选语言
function getPreferredLanguage(request: NextRequest): string {
  // 先读用户选择的语言（cookie）
  const savedLang = request.cookies.get("i18nextLng")?.value;
  if (savedLang) {
    const mappedLang = getBaseLanguage(savedLang);
    if (locales.includes(mappedLang as Locale)) {
      return mappedLang;
    }
  }

  // 再从 Accept-Language 头部获取语言偏好
  const acceptLanguage = request.headers.get("accept-language");
  if (acceptLanguage) {
    const preferredLangs = acceptLanguage
      .split(",")
      .map((lang) => {
        const [language, weight] = lang.split(";");
        return {
          language: language.trim(),
          weight: weight ? parseFloat(weight.split("=")[1]) : 1.0,
        };
      })
      .sort((a, b) => b.weight - a.weight);

    for (const { language } of preferredLangs) {
      const mappedLang = getBaseLanguage(language);
      if (locales.includes(mappedLang as Locale)) {
        return mappedLang;
      }
    }
  }

  // 默认返回英语
  return defaultLocale;
}

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // 如果是静态资源或 API 路由，直接返回
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/og/") ||
    // Apple fetches /.well-known/apple-app-site-association directly and
    // treats a redirect as "no association": never add a locale here.
    pathname.startsWith("/.well-known/") ||
    pathname.startsWith("/static") ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.json" ||
    pathname === "/sw.js" ||
    pathname.startsWith("/workbox-") ||
    pathname.startsWith("/locales/") ||
    pathname.startsWith("/licenses/") ||
    pathname.startsWith("/emoji/") ||
    pathname.match(/^\/icon-[\w-]+\.png$/) ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/llms.txt" ||
    // 兜底：任何带扩展名的路径都是文件，不是页面。此前这里是一份白名单，
    // 每加一类静态资源就得补一行，漏了就会被当成「语言前缀写错」补上
    // 前缀、变成 404——图标、hreflang-sitemap、演示视频都栽过一次。
    // 站内路由不带扩展名（/en、/en/faq、/en/996），所以不会误伤。
    /\.[a-z0-9]+$/i.test(pathname)
  ) {
    return NextResponse.next();
  }

  // 注意：这里不能把「首段不是合法语言码」当成语言前缀写错来处理。曾经的实现
  // 会把首段剥掉再重定向到默认语言，导致 /faq 变成 /en 而不是 /en/faq —— 路径
  // 被吃掉了。以前站内只有 /[lang] 一种路由所以没暴露，加了内容页后就会出问题。
  // 统一交给下面的逻辑：没有合法语言前缀就整体补上首选语言。这样 /faq 得到
  // /en/faq；而真正写错的 /xx/faq 会得到 /en/xx/faq 并 404，这是诚实的结果。

  // Share links leave for web.doneat.app before any language redirect.
  const moved = shareRedirect(request);
  if (moved) return moved;

  // 检查 URL 是否已经包含有效的语言代码
  const pathnameHasLocale = locales.some(
    (locale) => pathname.startsWith(`/${locale}/`) || pathname === `/${locale}`
  );

  if (pathnameHasLocale) return NextResponse.next();

  // 获取用户首选语言
  const locale = getPreferredLanguage(request);

  // 用 clone 而不是 new URL(path, base)：后者的第一个参数是绝对路径时会连同
  // 查询串一起替换掉。分享链接指向根路径并带着 ?s= 与 utm_*，走旧写法会在这次
  // 重定向中被整串丢弃——分享归因此前一直没生效，正是这个原因。
  const newUrl = request.nextUrl.clone();
  newUrl.pathname = `/${locale}${pathname}`;

  // 跳到哪种语言取决于 Accept-Language 与已保存的语言 cookie。声明 Vary，
  // 让缓存与爬虫都知道同一个 URL 会按这两项给出不同的跳转目标；`/` 也因此
  // 是 hreflang x-default 所指的按语言跳转首页（见 lib/site-urls.ts）。
  const response = NextResponse.redirect(newUrl);
  response.headers.set("Vary", "Accept-Language, Cookie");
  return response;
}

export const config = {
  matcher: [
    // Exclude no-op requests before invoking the function. Returning next()
    // inside middleware still consumes Active CPU, even for a cached page.
    // Keep locales literal: Next statically analyses matcher at build time.
    // middleware.test.ts checks every supported locale so this cannot drift.
    "/((?!api|og/|\\.well-known/|_next|static|favicon.ico|manifest.json|sw.js|workbox-[^/]+|locales|licenses/|emoji|robots.txt|sitemap.xml|llms.txt|baidu_verify_codeva-SXZydSeYe0.html|(?:en|zh-CN|zh-TW|zh-HK|ja|ko|fr|de|es|it|pt|ru|hi-IN|mr-IN|tr|ar|th|id|vi)(?:/|$)|.*\\.[a-zA-Z0-9]+$).*)",
    // Share links only: the locale root with a `from`, to move them to
    // web.doneat.app. Other locale pages still skip middleware entirely.
    {
      source: "/:lang(en|zh-CN|zh-TW|zh-HK|ja|ko|fr|de|es|it|pt|ru|hi-IN|mr-IN|tr|ar|th|id|vi)",
      has: [{ type: "query", key: "from" }],
    },
  ],
};
