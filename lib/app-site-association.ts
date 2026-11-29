import { siteConfig } from "@/config/site";

// App Clip 实验（等 iOS 的 docs/app-clip.md 定稿后再合入）。
// public/.well-known/apple-app-site-association 目前只列 appclips；完整 App 的
// applinks 等分享网址改版时再加。

export const APP_CLIP_BUNDLE_ID = "com.rainif.offworkcountdown.macappstore.Clip";

/** Smart App Banner on the share page (app/[lang]/share): the App Clip card. */
export const APP_CLIP_BANNER = `app-id=${siteConfig.appStoreId}, app-clip-bundle-id=${APP_CLIP_BUNDLE_ID}, app-clip-display=card`;
