// Google AdSense for the browser site only. The installed PWA, the Desktop
// shell, the Chrome extension and the native apps never load it: the loader
// lives behind IS_WEB_BUILD and bails out when the page runs as an installed
// app. Auto ads are configured in the AdSense console; the EEA/UK/CH consent
// message is Google's own (Privacy & messaging), served by the same script.
export const ADSENSE_CLIENT_ID = "ca-pub-9912554861143289";
export const ADSENSE_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT_ID}`;

const TIMER_INLINE_SLOT = "6578416327";
export const ADSENSE_SLOTS = {
  // ponytail: keep serving the existing unit until AdSense issues these three IDs.
  homeRailLeft: TIMER_INLINE_SLOT,
  homeRailRight: TIMER_INLINE_SLOT,
  homeBelowFold: TIMER_INLINE_SLOT,
  toolsInline: TIMER_INLINE_SLOT,
} as const;
export type AdPlacement = keyof typeof ADSENSE_SLOTS;
export type AdRailPlacement = Extract<AdPlacement, "homeRailLeft" | "homeRailRight">;

export const AD_RAIL_DISMISS_MS = 24 * 60 * 60 * 1000;

export function isAdRailDismissed(value: string | null, now: number): boolean {
  const expiresAt = Number(value);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

/** Mount the ad when its marker approaches the viewport. */
export function observeAdProximity(
  marker: Element,
  show: () => void,
  waitForScroll = false,
): () => void {
  let observer: IntersectionObserver | undefined;
  const start = () => {
    if (waitForScroll && window.scrollY <= 0) return;
    if (waitForScroll) window.removeEventListener("scroll", start);
    if (typeof IntersectionObserver === "undefined") {
      show();
      return;
    }
    observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer?.disconnect();
      show();
    }, { rootMargin: "200px 0px" });
    observer.observe(marker);
  };

  if (waitForScroll) window.addEventListener("scroll", start, { passive: true });
  start();
  return () => {
    if (waitForScroll) window.removeEventListener("scroll", start);
    observer?.disconnect();
  };
}

/**
 * Every browser page under `/{lang}` may show ads, the timer included: the
 * ad-free experience is the installed apps. The floating mini timer
 * (`/{lang}/mini`, Desktop only) never does, and `/` only redirects.
 */
export function isAdEligiblePath(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  return segments.length >= 1 && segments[1] !== "mini";
}

export interface AdContext {
  pathname: string;
  hostname: string;
  /** Hostname of siteConfig.webAppUrl; previews and localhost never show ads. */
  productionHostname: string;
  installedApp: boolean;
  search?: string;
}

export function shouldLoadAds(ctx: AdContext): boolean {
  return (
    !ctx.installedApp &&
    ctx.hostname === ctx.productionHostname &&
    !new URLSearchParams(ctx.search).has("s") &&
    isAdEligiblePath(ctx.pathname)
  );
}

/** Fired on window when a visitor closes an ad unit; AdFreeInvite answers it. */
export const AD_CLOSED_EVENT = "owc:ad-closed";
