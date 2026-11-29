"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  AD_CLOSED_EVENT, AD_RAIL_DISMISS_KEY, AD_RAIL_DISMISS_MS, ADSENSE_CLIENT_ID, ADSENSE_SLOTS,
  isAdRailDismissed, observeAdProximity, type AdPlacement, type AdRailPlacement,
} from "@/lib/ads";
import { adsAllowedHere } from "@/components/AdSenseLoader";
import {
  DESKTOP_INVITE_CLOSED,
  desktopInviteWillShow,
} from "@/components/DesktopDownloadInvite";

type AdsQueue = unknown[];

/**
 * Wide, tall windows where a vertical rail fits beside the 448 px timer card
 * without touching it or the window edge. Below this the rails are not
 * rendered at all (never requested hidden, which AdSense rejects).
 */
export const AD_RAIL_MEDIA = "(min-width: 1024px) and (min-height: 720px)";
const AD_RAIL_WIDE_MEDIA = "(min-width: 1280px)";

/**
 * One in-page ad. Renders nothing on the server, in an installed PWA, on
 * Desktop or off the production host (same gate as AdSenseLoader), so the app
 * shell never gets an empty box. The wrapper collapses if Google returns no ad.
 *
 * - `inline` (default): responsive, no reserved height. Placements sit below
 *   the first screen or after the main content, so a late ad does not move
 *   what the reader is looking at and a blocked script leaves no gap.
 * - `rail`: a 160 px or 300 px responsive vertical unit beside the first-screen
 *   card on wide screens. Closing either side dismisses both rails for 24 hours.
 */
export function AdSenseUnit({
  placement,
  className = "",
  lazy = placement === "homeBelowFold",
  avoidDesktopInvite = false,
  closeLabel = "Close",
}: {
  placement: AdPlacement;
  className?: string;
  lazy?: boolean;
  /** The bottom-right desktop invite would cover this rail: load after it closes. */
  avoidDesktopInvite?: boolean;
  /** Localized accessible label for the rail close button (rails live inside I18nProvider). */
  closeLabel?: string;
}) {
  const pathname = usePathname();
  const isRail = placement === "homeRailLeft" || placement === "homeRailRight";
  const slot = ADSENSE_SLOTS[placement];
  const [enabled, setEnabled] = useState(false);
  const [railWidth, setRailWidth] = useState<160 | 300 | null>(null);
  const [closed, setClosed] = useState(false);
  const ins = useRef<HTMLModElement>(null);
  const requested = useRef<HTMLModElement | null>(null);
  const marker = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const ready = enabled && (!lazy || nearViewport);

  useEffect(() => {
    if (!adsAllowedHere(pathname)) return setEnabled(false);
    if (!isRail) {
      setEnabled(true);
      return;
    }

    const isDismissed = () => {
      try {
        return isAdRailDismissed(window.localStorage.getItem(AD_RAIL_DISMISS_KEY), Date.now());
      } catch {
        // This visit can still dismiss the rail when storage is unavailable.
        return false;
      }
    };
    if (isDismissed()) return setEnabled(false);

    // Choose a rail width once. If it stops fitting, remove the unit without
    // requesting a replacement on resize.
    const canFit = window.matchMedia(AD_RAIL_MEDIA);
    if (!canFit.matches) return setEnabled(false);
    const wide = window.matchMedia(AD_RAIL_WIDE_MEDIA);
    const width: 160 | 300 = wide.matches ? 300 : 160;
    setRailWidth(width);
    const fits = () => canFit.matches && (width === 160 || wide.matches);
    const show = () => { if (fits() && !isDismissed()) setEnabled(true); };
    const onResize = () => { if (!fits()) setEnabled(false); };
    const onRailClosed = (event: Event) => {
      const detail = (event as CustomEvent<AdRailPlacement | undefined>).detail;
      if (detail === "homeRailLeft" || detail === "homeRailRight") {
        setClosed(true);
      }
    };

    // The right rail waits until the desktop invite finishes leaving.
    if (avoidDesktopInvite && desktopInviteWillShow()) {
      window.addEventListener(DESKTOP_INVITE_CLOSED, show, { once: true });
    } else {
      show();
    }
    window.addEventListener(AD_CLOSED_EVENT, onRailClosed);
    canFit.addEventListener("change", onResize);
    wide.addEventListener("change", onResize);
    return () => {
      window.removeEventListener(DESKTOP_INVITE_CLOSED, show);
      window.removeEventListener(AD_CLOSED_EVENT, onRailClosed);
      canFit.removeEventListener("change", onResize);
      wide.removeEventListener("change", onResize);
    };
  }, [pathname, isRail, avoidDesktopInvite]);

  useEffect(() => {
    if (!enabled || !lazy || nearViewport || !marker.current) return;
    // The first home marker can sit within 200px on initial load.
    return observeAdProximity(
      marker.current,
      () => setNearViewport(true),
      placement === "homeBelowFold",
    );
  }, [enabled, lazy, nearViewport, placement]);

  useEffect(() => {
    const el = ins.current;
    // Push once per <ins>; React may run effects twice in development.
    if (!el || requested.current === el || el.hasAttribute("data-adsbygoogle-status")) return;
    requested.current = el;
    try {
      const w = window as Window & { adsbygoogle?: AdsQueue };
      (w.adsbygoogle = w.adsbygoogle || []).push({});
    } catch {
      // An ad request failing must never break the timer.
    }
  }, [ready]);

  if (!enabled || closed) return null;
  if (!ready) return <div ref={marker} className="h-px w-full" aria-hidden="true" />;

  if (isRail && railWidth) {
    return (
      <div
        // Keep Google's own auto side rails from overlapping this unit.
        {...{ "google-side-rail-overlap": "false" }}
        className={`[&:has(ins[data-ad-status=filled])>button]:grid [&:has(ins[data-ad-status=unfilled])]:hidden ${className}`}
        style={{ width: railWidth }}
      >
        {/* AdSense lets visitors close a unit "by clicking a box". The button
            sits above the ad with a gap, never over it or its AdChoices icon,
            so it cannot cause accidental ad clicks, and stays hidden until an
            ad fills so blocked scripts never leave a stray close button. */}
        <button
          type="button"
          onClick={() => {
            setClosed(true);
            try {
              window.localStorage.setItem(AD_RAIL_DISMISS_KEY, String(Date.now() + AD_RAIL_DISMISS_MS));
            } catch {
              // Both rails still stay dismissed for this visit.
            }
            window.dispatchEvent(new CustomEvent(AD_CLOSED_EVENT, { detail: placement }));
          }}
          aria-label={closeLabel}
          title={closeLabel}
          className="absolute -top-8 end-0 hidden h-6 w-6 place-items-center rounded-full text-gray-400 transition-colors hover:bg-black/5 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:text-gray-500 dark:hover:bg-white/10 dark:hover:text-gray-200"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <ins
          ref={ins}
          className="adsbygoogle"
          style={{ display: "block", width: railWidth }}
          data-ad-client={ADSENSE_CLIENT_ID}
          data-ad-slot={slot}
          data-ad-format="vertical"
          data-full-width-responsive="false"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative z-30 w-full [&:has(ins[data-ad-status=unfilled])]:hidden ${className}`}
    >
      <ins
        ref={ins}
        className="adsbygoogle"
        style={{ display: "block" }}
        data-ad-client={ADSENSE_CLIENT_ID}
        data-ad-slot={slot}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  );
}
