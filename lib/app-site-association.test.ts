import { describe, expect, it } from "vitest";
import { locales } from "@/i18n-config";
import { APP_CLIP_BANNER, buildAppSiteAssociation } from "./app-site-association";

describe("apple-app-site-association", () => {
  const file = buildAppSiteAssociation("ABCDE12345");

  it("lets the App Clip be invoked from this domain", () => {
    expect(file.appclips.apps).toEqual(["ABCDE12345.com.rainif.offworkcountdown.macappstore.Clip"]);
  });

  it("hands the full app only shared countdown links that carry s", () => {
    const [detail] = file.applinks.details;
    expect(detail.appIDs).toEqual(["ABCDE12345.com.rainif.offworkcountdown.macappstore"]);
    for (const c of detail.components) {
      expect(c["?"].s).toBe("?*");
      expect(["share", "reply"]).toContain(c["?"].from);
      expect(c["/"]).not.toContain("*");
    }
    const paths = new Set(detail.components.map((c) => c["/"]));
    expect([...paths].sort()).toEqual(["/", "/share", ...locales.map((l) => `/${l}`)].sort());
  });

  it("asks for the App Clip card in the share landing banner", () => {
    expect(APP_CLIP_BANNER).toBe(
      "app-id=6802803318, app-clip-bundle-id=com.rainif.offworkcountdown.macappstore.Clip, app-clip-display=card"
    );
  });
});
