"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { siteConfig } from "@/config/site";
import { AD_CLOSED_EVENT, ADSENSE_SRC, shouldLoadAds } from "@/lib/ads";

const SCRIPT_ID = "adsense-loader";
/** Height of Google's bottom anchor ad while it is on screen, for fixed UI to sit above. */
const ANCHOR_VAR = "--ad-anchor-h";
/** Phones and small tablets: the bottom anchor bar. Wider screens follow the console (off). */
const ANCHOR_MEDIA = "(max-width: 1023px)";

/** True for an installed PWA (any platform) or a Play-installed web wrapper. */
export function isInstalledApp(): boolean {
  const modes = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"];
  return (
    modes.some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith("android-app://")
  );
}

/** The single client-side gate shared by the loader and every ad unit. */
export function adsAllowedHere(pathname: string): boolean {
  return shouldLoadAds({
    pathname,
    hostname: window.location.hostname,
    productionHostname: new URL(siteConfig.webAppUrl).hostname,
    installedApp: isInstalledApp(),
    // Keep shared shift links (`from=share`) ad-free.
    search: window.location.search,
  });
}

/**
 * Publishes the on-screen height of Google's anchor ad as `--ad-anchor-h` on
 * <html> (0 when absent, closed or off screen). Fixed bottom UI adds it to its
 * offset so it never covers the ad and the ad never covers it. Google appends
 * the anchor to <html> (observed 2026-11: 139 px on a phone incl. the close
 * handle, 25 px of handle left after closing); only that element is observed.
 */
function trackAnchorHeight(): () => void {
  const root = document.documentElement;
  let anchor: HTMLElement | null = null;
  let announcedClose = false;
  let lastHeight = -1;
  let updateFrame = 0;
  let findFrame = 0;
  let listeningScroll = false;

  const applyHeight = () => {
    updateFrame = 0;
    // The visitor closed the bar with Google's own handle (we may not add a
    // close button to Google's ad): offer the ad-free apps, as for side rails.
    if (!announcedClose && anchor?.getAttribute("data-anchor-status") === "dismissed") {
      announcedClose = true;
      window.dispatchEvent(new Event(AD_CLOSED_EVENT));
    }
    let h = 0;
    if (anchor?.isConnected && getComputedStyle(anchor).display !== "none") {
      const top = anchor.getBoundingClientRect().top;
      if (top < window.innerHeight) h = Math.round(window.innerHeight - top);
    }
    if (h !== lastHeight) {
      lastHeight = h;
      root.style.setProperty(ANCHOR_VAR, `${h}px`);
    }
  };

  const scheduleUpdate = () => {
    if (updateFrame) return;
    updateFrame = window.requestAnimationFrame(applyHeight);
  };

  const resize = new ResizeObserver(scheduleUpdate);
  const attrs = new MutationObserver(scheduleUpdate);

  const detachScroll = () => {
    if (!listeningScroll) return;
    listeningScroll = false;
    window.removeEventListener("scroll", scheduleFind);
  };

  const find = () => {
    findFrame = 0;
    const next = document.querySelector<HTMLElement>(
      ":root > ins[data-anchor-status], body > ins[data-anchor-status]",
    );
    if (next && next !== anchor) {
      anchor = next;
      resize.observe(next);
      attrs.observe(next, { attributes: true, attributeFilter: ["style", "data-anchor-status"] });
      // Google slides the bar in and out; settle after the transition too.
      next.addEventListener("transitionend", scheduleUpdate);
      // Once the anchor element is observed directly, stop running DOM lookups
      // and layout reads on every scroll frame.
      detachScroll();
    }
    scheduleUpdate();
  };

  const scheduleFind = () => {
    if (findFrame) return;
    findFrame = window.requestAnimationFrame(find);
  };

  const children = new MutationObserver(scheduleFind);
  children.observe(root, { childList: true });
  children.observe(document.body, { childList: true });
  // Google may mark the element as an anchor after inserting it; check on
  // scroll only until the anchor is found.
  listeningScroll = true;
  window.addEventListener("scroll", scheduleFind, { passive: true });
  window.addEventListener("resize", scheduleUpdate);
  find();
  return () => {
    children.disconnect();
    resize.disconnect();
    attrs.disconnect();
    anchor?.removeEventListener("transitionend", scheduleUpdate);
    detachScroll();
    window.removeEventListener("resize", scheduleUpdate);
    if (updateFrame) window.cancelAnimationFrame(updateFrame);
    if (findFrame) window.cancelAnimationFrame(findFrame);
  };
}

/**
 * Loads AdSense once, after hydration, so an installed PWA is detected before
 * any ad request is made. Client navigation keeps the script loaded.
 *
 * `data-overlays="collapsed-bottom"` limits anchor ads to Google's regular,
 * short bottom bar: no top anchor and no collapsible anchor (which opens
 * large and left a tall blank band at the page bottom). Visitors can close it;
 * it returns on the next page load. It overrides the console's anchor setting,
 * so it is set only below 1024 px; wide screens keep the console setting (off)
 * so a desktop bar cannot cover the side rails.
 */
export function AdSenseLoader() {
  const pathname = usePathname();

  useEffect(() => {
    if (document.getElementById(SCRIPT_ID)) return;
    if (!adsAllowedHere(pathname)) return;
    const isMobileViewport = window.matchMedia(ANCHOR_MEDIA).matches;
    const inject = () => {
      if (document.getElementById(SCRIPT_ID)) return;
      const script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.async = true;
      script.src = ADSENSE_SRC;
      script.crossOrigin = "anonymous";
      if (isMobileViewport) script.dataset.overlays = "collapsed-bottom";
      document.head.appendChild(script);
    };
    if (!isMobileViewport) {
      inject();
      return;
    }
    // Keep third-party ad script evaluation out of the critical mobile LCP
    // and first-interaction window; queued adsbygoogle.push() calls drain once
    // the script arrives.
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === "function") {
      const idleId = w.requestIdleCallback(inject, { timeout: 1200 });
      return () => w.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(inject, 800);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    if (!adsAllowedHere(pathname)) return;
    if (!window.matchMedia(ANCHOR_MEDIA).matches) return;
    return trackAnchorHeight();
  }, [pathname]);

  return null;
}
