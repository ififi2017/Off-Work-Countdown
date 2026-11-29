import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AD_RAIL_DISMISS_KEY, AD_RAIL_DISMISS_MS, ADSENSE_SLOTS, ADSENSE_SRC,
  isAdEligiblePath, isAdRailDismissed, observeAdProximity, shouldLoadAds,
} from "./ads";

afterEach(() => vi.unstubAllGlobals());

const base = {
  pathname: "/en/996",
  hostname: "off.rainif.com",
  productionHostname: "off.rainif.com",
  installedApp: false,
};

describe("isAdEligiblePath", () => {
  it("allows the timer and content pages", () => {
    for (const p of ["/en", "/zh-CN", "/en/", "/en/996", "/en/work-hours-calculator", "/zh-CN/salary/cn/monthly-to-daily", "/en/tools"]) {
      expect(isAdEligiblePath(p)).toBe(true);
    }
  });
  it("skips the redirecting root and the mini timer", () => {
    for (const p of ["/", "/en/mini", "/zh-CN/mini", "/en/get"]) {
      expect(isAdEligiblePath(p)).toBe(false);
    }
  });
});

describe("shouldLoadAds", () => {
  it("loads in a normal production browser tab", () => {
    expect(shouldLoadAds(base)).toBe(true);
  });
  it("never loads inside an installed PWA", () => {
    expect(shouldLoadAds({ ...base, installedApp: true })).toBe(false);
  });
  it("never loads on previews or localhost", () => {
    expect(shouldLoadAds({ ...base, hostname: "owc-git-x.vercel.app" })).toBe(false);
    expect(shouldLoadAds({ ...base, hostname: "localhost" })).toBe(false);
  });
  it("skips shared shift links while keeping preset and calculator entries", () => {
    expect(shouldLoadAds({ ...base, pathname: "/en", search: "?s=0900-1800&from=share" })).toBe(false);
    expect(shouldLoadAds({ ...base, pathname: "/en", search: "?s=0900-1830&vs=0900-1800&from=reply" })).toBe(false);
    expect(shouldLoadAds({ ...base, pathname: "/en", search: "?from=share-plan" })).toBe(false);
    expect(shouldLoadAds({ ...base, pathname: "/en", search: "?s=0900-2100" })).toBe(true);
    expect(shouldLoadAds({ ...base, pathname: "/en", search: "?s=0900-1800&from=calculator" })).toBe(true);
    expect(shouldLoadAds({ ...base, pathname: "/en", search: "?utm_source=share" })).toBe(true);
  });
  it("loads on the timer in a browser tab but not in the installed app", () => {
    expect(shouldLoadAds({ ...base, pathname: "/en" })).toBe(true);
    expect(shouldLoadAds({ ...base, pathname: "/en", installedApp: true })).toBe(false);
  });
});

describe("ADSENSE_SRC", () => {
  it("targets the approved publisher", () => {
    expect(ADSENSE_SRC).toContain("client=ca-pub-9912554861143289");
  });
});

describe("ad placements", () => {
  it("maps each placement to a distinct display unit and retains the existing below-fold unit", () => {
    expect(Object.keys(ADSENSE_SLOTS)).toEqual(["homeRailLeft", "homeRailRight", "homeBelowFold", "toolsInline"]);
    const slots = Object.values(ADSENSE_SLOTS);
    expect(slots.every((slot) => /^\d{10}$/.test(slot))).toBe(true);
    expect(new Set(slots).size).toBe(slots.length);
    expect(ADSENSE_SLOTS.homeBelowFold).toBe("6578416327");
  });
});

describe("rail dismissal", () => {
  it("uses one shared key so closing either rail dismisses both for 24 hours", () => {
    expect(AD_RAIL_DISMISS_KEY).toBe("owc:ad-rails-dismissed-until");
    const closedAt = Date.UTC(2026, 10, 29);
    const expiresAt = String(closedAt + AD_RAIL_DISMISS_MS);
    expect(isAdRailDismissed(expiresAt, closedAt + 86_399_999)).toBe(true);
    expect(isAdRailDismissed(expiresAt, closedAt + 86_400_000)).toBe(false);
  });

  it("ignores missing and invalid expiry values", () => {
    for (const value of [null, "", "Infinity", "invalid"]) {
      expect(isAdRailDismissed(value, Date.now())).toBe(false);
    }
  });
});

describe("inline ad proximity", () => {
  it("waits until the marker intersects the 200px preload area, then disconnects", () => {
    const marker = {} as Element;
    const show = vi.fn();
    const observe = vi.fn();
    const disconnect = vi.fn();
    let notify: (entries: Array<{ isIntersecting: boolean }>) => void = () => {};
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: typeof notify, options: IntersectionObserverInit) {
        expect(options.rootMargin).toBe("200px 0px");
        notify = callback;
      }
      observe = observe;
      disconnect = disconnect;
    });

    const cleanup = observeAdProximity(marker, show);
    expect(observe).toHaveBeenCalledWith(marker);
    notify([{ isIntersecting: false }]);
    expect(show).not.toHaveBeenCalled();
    notify([{ isIntersecting: true }]);
    expect(show).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    cleanup();
  });

  it("can require a downward scroll before observing the marker", () => {
    let scroll = () => {};
    const page = {
      scrollY: 0,
      addEventListener: vi.fn((_event: string, listener: () => void) => { scroll = listener; }),
      removeEventListener: vi.fn(),
    };
    const observe = vi.fn();
    vi.stubGlobal("window", page);
    vi.stubGlobal("IntersectionObserver", class {
      observe = observe;
      disconnect = vi.fn();
    });

    const marker = {} as Element;
    const cleanup = observeAdProximity(marker, vi.fn(), true);
    expect(observe).not.toHaveBeenCalled();
    scroll();
    expect(observe).not.toHaveBeenCalled();
    page.scrollY = 1;
    scroll();
    expect(observe).toHaveBeenCalledExactlyOnceWith(marker);
    expect(page.removeEventListener).toHaveBeenCalledWith("scroll", scroll);
    cleanup();
  });

  it("mounts immediately in browsers without IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const show = vi.fn();
    observeAdProximity({} as Element, show);
    expect(show).toHaveBeenCalledOnce();
  });
});
