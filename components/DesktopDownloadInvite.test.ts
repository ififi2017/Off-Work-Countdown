import { afterEach, describe, expect, it, vi } from "vitest";
import { desktopInviteWillShow } from "./DesktopDownloadInvite";

afterEach(() => vi.unstubAllGlobals());

function preview({
  userAgent = "Macintosh",
  maxTouchPoints = 0,
  dismissed = false,
  mode = "browser",
  search = "",
} = {}) {
  vi.stubGlobal("window", {
    location: { search },
    matchMedia: (query: string) => ({ matches: query === `(display-mode: ${mode})` }),
  });
  vi.stubGlobal("document", { referrer: "" });
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) =>
      dismissed && key === "desktop-download-invite-v1-dismissed" ? "true" : null,
  });
  return desktopInviteWillShow();
}

describe("desktop download link below the timer", () => {
  it("keeps the direct invitation for Mac and Windows, including calculator arrivals", () => {
    expect(preview()).toBe(true);
    expect(preview({ userAgent: "Windows NT 10.0", search: "?s=0700-1530&from=calculator" })).toBe(true);
    expect(preview({ dismissed: true })).toBe(false);
  });

  it("leaves phones and iPads to the device-neutral app invitation", () => {
    expect(preview({ userAgent: "iPhone" })).toBe(false);
    expect(preview({ userAgent: "Android" })).toBe(false);
    expect(preview({ maxTouchPoints: 5 })).toBe(false);
  });

  it("stays off installed apps and pages with a separate share offer", () => {
    expect(preview({ mode: "standalone" })).toBe(false);
    expect(preview({ mode: "window-controls-overlay" })).toBe(false);
    expect(preview({ search: "?s=0900-1800&from=share" })).toBe(false);
    expect(preview({ search: "?from=share-plan" })).toBe(false);
  });
});
