import { locales } from "@/i18n-config";
import { siteConfig } from "@/config/site";

// App Clip 实验（等 iOS 的 docs/app-clip.md 定稿后再合入）。
// off.rainif.com/.well-known/apple-app-site-association 的内容：App Clip 可以由
// 这个域名唤起；完整 App 只接分享链接（带 s，且 from=share 或 reply），网站的
// 其余页面照常在浏览器里打开。

/** Apple Developer Team ID. Empty until it is filled in; the file then 404s. */
export const APPLE_TEAM_ID = "";

export const APP_BUNDLE_ID = "com.rainif.offworkcountdown.macappstore";
export const APP_CLIP_BUNDLE_ID = `${APP_BUNDLE_ID}.Clip`;

/** Smart App Banner content for share landings: the App Clip card. */
export const APP_CLIP_BANNER = `app-id=${siteConfig.appStoreId}, app-clip-bundle-id=${APP_CLIP_BUNDLE_ID}, app-clip-display=card`;

/** Paths a share link can arrive on: the root, /share and each locale root. */
export const SHARE_LINK_PATHS = ["/", "/share", ...locales.map((lang) => `/${lang}`)];

export function buildAppSiteAssociation(teamId: string) {
  const components = SHARE_LINK_PATHS.flatMap((path) =>
    (["share", "reply"] as const).map((from) => ({
      "/": path,
      "?": { s: "?*", from },
      comment: `Shared countdown (${from})`,
    }))
  );
  return {
    applinks: {
      details: [{ appIDs: [`${teamId}.${APP_BUNDLE_ID}`], components }],
    },
    appclips: {
      apps: [`${teamId}.${APP_CLIP_BUNDLE_ID}`],
    },
  };
}
