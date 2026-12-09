import { describe, it, expect } from "vitest";
import {
  buildShareUrl,
  buildShareText,
  formatShareDisplayUrl,
  platformShareUrl,
  SHARE_IMAGE_FILENAME,
  encodeShift,
  decodeShift,
  decodeShiftGroup,
  SHARE_GROUP_MAX,
  parseShareLanding,
  parseShareParams,
  type ShareParams,
  type SharePlatform,
} from "./share";
import { siteConfig } from "@/config/site";
import { moods, defaultMood, getMood } from "./moods";
import { trackedEvents, isTrackedEvent } from "./analytics-events";

const base = "https://off.rainif.com/";

describe("buildShareUrl", () => {
  it("appends UTM params for attribution", () => {
    const url = buildShareUrl(base, "text");
    expect(url).toContain("utm_source=share");
    expect(url).toContain("utm_medium=text");
    expect(url).toContain("utm_campaign=countdown");
  });

  it("distinguishes text vs image medium", () => {
    expect(buildShareUrl(base, "image")).toContain("utm_medium=image");
  });

  it("produces a valid absolute URL", () => {
    expect(() => new URL(buildShareUrl(base, "text"))).not.toThrow();
  });

  it("lands on the Web App origin, never the official site", () => {
    const url = buildShareUrl(siteConfig.webAppUrl, "text", { start: "09:00", end: "18:00" });
    expect(url.startsWith("https://off.rainif.com/")).toBe(true);
    expect(url).not.toContain("doneat.app");
    expect(formatShareDisplayUrl(url)).toBe("off.rainif.com");
  });

  it("names the downloaded card after the current brand", () => {
    expect(SHARE_IMAGE_FILENAME).toBe("doneat.png");
    expect(SHARE_IMAGE_FILENAME).not.toMatch(/off-work/i);
  });
});

describe("encodeShift / decodeShift", () => {
  it("round-trips a shift through the compact form", () => {
    const shift = { start: "09:00", end: "18:00" };
    expect(encodeShift(shift)).toBe("0900-1800");
    expect(decodeShift(encodeShift(shift))).toEqual(shift);
  });

  it("round-trips an overnight shift", () => {
    const shift = { start: "22:30", end: "06:15" };
    expect(decodeShift(encodeShift(shift))).toEqual(shift);
  });

  it("rejects malformed input rather than guessing", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "0900",
      "09:00-18:00",
      "0900_1800",
      "2500-1800", // 小时越界
      "0960-1800", // 分钟越界
      "0900-2400",
      "abcd-efgh",
      "0900-1800extra",
    ]) {
      expect(decodeShift(bad)).toBeNull();
    }
  });

  it("rejects a zero-length shift, which the app also refuses", () => {
    expect(decodeShift("0900-0900")).toBeNull();
  });
});

describe("buildShareUrl with a shift", () => {
  it("carries the shift and a share marker", () => {
    const url = buildShareUrl(base, "text", { start: "09:00", end: "18:00" });
    expect(url).toContain("s=0900-1800");
    expect(url).toContain("from=share");
  });

  it("omits shift params when no shift is given", () => {
    const url = buildShareUrl(base, "text");
    expect(url).not.toContain("s=");
    expect(url).not.toContain("from=");
  });

  it("never leaks salary-related params", () => {
    const url = buildShareUrl(base, "image", { start: "22:00", end: "06:00" });
    for (const leak of ["salary", "amount", "monthly", "daily", "earn"]) {
      expect(url.toLowerCase()).not.toContain(leak);
    }
  });
});

describe("reply links", () => {
  const theirs = { start: "09:00", end: "18:00" };
  const mine = { start: "09:00", end: "18:30" };

  it("round-trips s and vs through a reply link", () => {
    const url = new URL(buildShareUrl(base, "text", mine, { vs: theirs }));
    expect(url.searchParams.get("s")).toBe("0900-1830");
    expect(url.searchParams.get("vs")).toBe("0900-1800");
    expect(url.searchParams.get("from")).toBe("reply");
    expect(parseShareLanding(url.search)).toEqual({ source: "reply", shift: mine, vs: theirs });
  });

  it("carries nothing but the two shifts", () => {
    const url = new URL(buildShareUrl(base, "image", mine, { vs: theirs }));
    const keys = [...url.searchParams.keys()].filter((k) => !k.startsWith("utm_"));
    expect(keys.sort()).toEqual(["from", "s", "vs"]);
  });

  it("ignores an invalid vs, both when building and when opening", () => {
    const built = new URL(buildShareUrl(base, "text", mine, { vs: { start: "09:00", end: "09:00" } }));
    expect(built.searchParams.has("vs")).toBe(false);
    expect(built.searchParams.get("from")).toBe("share");
    expect(parseShareLanding("?s=0900-1830&vs=2500-1800&from=reply")).toEqual({ source: "share", shift: mine });
    expect(parseShareLanding("?s=0900-1830&from=reply")).toEqual({ source: "share", shift: mine });
  });

  it("keeps s and vs when both are the same shift", () => {
    const url = new URL(buildShareUrl(base, "text", theirs, { vs: theirs }));
    expect(url.searchParams.get("s")).toBe(url.searchParams.get("vs"));
    expect(parseShareLanding(url.search)).toEqual({ source: "reply", shift: theirs, vs: theirs });
  });

  it("opens a plan link without any shift and rejects unmarked or invalid links", () => {
    expect(parseShareLanding("?from=share-plan")).toEqual({ source: "share-plan" });
    expect(parseShareLanding("?s=0900-1800")).toBeNull();
    expect(parseShareLanding("?s=0900-1800&from=calculator")).toBeNull();
    expect(parseShareLanding("?s=bad&from=share")).toBeNull();
  });
});

// parseShareParams 是 iOS / Android 移植时照抄的规格：每一行都是一条要在
// Swift / Kotlin 里得到同样结果的案例。
describe("parseShareParams", () => {
  const nine = { start: "09:00", end: "18:00" };
  const later = { start: "09:00", end: "18:30" };
  const night = { start: "22:00", end: "06:00" };
  const none: ShareParams = { shift: null, viewerShift: null, group: null, from: null };
  const cases: [string, string, ShareParams][] = [
    // 正常的三种链接
    ["share link", "?s=0900-1800&from=share", { shift: nine, viewerShift: null, group: null, from: "share" }],
    ["reply link", "?s=0900-1830&vs=0900-1800&from=reply", { shift: later, viewerShift: nine, group: null, from: "reply" }],
    ["plan link without a shift", "?from=share-plan", { shift: null, viewerShift: null, group: null, from: "share-plan" }],
    ["overnight shift", "?s=2200-0600&from=share", { shift: night, viewerShift: null, group: null, from: "share" }],
    ["s and vs are the same shift", "?s=0900-1800&vs=0900-1800&from=reply", { shift: nine, viewerShift: nine, group: null, from: "reply" }],
    // 空和缺失
    ["empty string", "", none],
    ["only a question mark", "?", none],
    ["no leading question mark", "s=0900-1800&from=share", { shift: nine, viewerShift: null, group: null, from: "share" }],
    ["empty values", "?s=&vs=&from=", none],
    ["key without a value", "?s&from", none],
    // from 只认三个值，大小写敏感
    ["unknown from", "?s=0900-1800&from=calculator", { shift: nine, viewerShift: null, group: null, from: null }],
    ["upper-case from", "?s=0900-1800&from=SHARE", { shift: nine, viewerShift: null, group: null, from: null }],
    ["from with spaces", "?s=0900-1800&from=%20share", { shift: nine, viewerShift: null, group: null, from: null }],
    ["from=share_plan with underscore", "?from=share_plan", none],
    ["missing from", "?s=0900-1800", { shift: nine, viewerShift: null, group: null, from: null }],
    // s / vs 逐个用 decodeShift 校验，互不影响
    ["invalid s keeps a valid vs", "?s=2500-1800&vs=0900-1800&from=reply", { shift: null, viewerShift: nine, group: null, from: "reply" }],
    ["invalid vs keeps a valid s", "?s=0900-1830&vs=0900-0900&from=reply", { shift: later, viewerShift: null, group: null, from: "reply" }],
    ["vs without s", "?vs=0900-1800&from=reply", { shift: null, viewerShift: nine, group: null, from: "reply" }],
    ["vs on a share link is still read", "?s=0900-1800&vs=0900-1830&from=share", { shift: nine, viewerShift: later, group: null, from: "share" }],
    ["s on a plan link is still read", "?s=0900-1800&from=share-plan", { shift: nine, viewerShift: null, group: null, from: "share-plan" }],
    ["colon form is not accepted", "?s=09:00-18:00&from=share", { shift: null, viewerShift: null, group: null, from: "share" }],
    ["minutes out of range", "?s=0960-1800&from=share", { shift: null, viewerShift: null, group: null, from: "share" }],
    ["hour 24", "?s=0900-2400&from=share", { shift: null, viewerShift: null, group: null, from: "share" }],
    ["trailing characters", "?s=0900-1800x&from=share", { shift: null, viewerShift: null, group: null, from: "share" }],
    ["plus decodes to a space", "?s=+0900-1800&from=share", { shift: null, viewerShift: null, group: null, from: "share" }],
    ["percent-encoded value is decoded", "?s=0900%2D1800&from=share", { shift: nine, viewerShift: null, group: null, from: "share" }],
    // 重复的键只看第一个
    ["first s wins", "?s=0900-1800&s=0900-1830&from=share", { shift: nine, viewerShift: null, group: null, from: "share" }],
    ["first invalid s still wins", "?s=bad&s=0900-1800&from=share", { shift: null, viewerShift: null, group: null, from: "share" }],
    ["first from wins", "?from=calculator&from=share&s=0900-1800", { shift: nine, viewerShift: null, group: null, from: null }],
    // 其他参数忽略
    [
      "utm and unknown keys are ignored",
      "?utm_source=share&utm_medium=text&s=0900-1800&x=1&from=share",
      { shift: nine, viewerShift: null, group: null, from: "share" },
    ],
    ["keys are case-sensitive", "?S=0900-1800&VS=0900-1830&From=share", none],
    // g：三人以上的比较，整组有效或整组为 null，不影响其他字段
    [
      "group link",
      "?s=0900-1800&g=0900-1800,0900-1830,2200-0600&from=reply",
      { shift: nine, viewerShift: null, group: [nine, later, night], from: "reply" },
    ],
    ["group keeps repeated shifts", "?g=0900-1800,0900-1800&from=reply", { shift: null, viewerShift: null, group: [nine, nine], from: "reply" }],
    ["group of one", "?g=0900-1800&from=reply", { shift: null, viewerShift: null, group: [nine], from: "reply" }],
    ["one bad item voids the group", "?s=0900-1800&g=0900-1800,2500-1800&from=reply", { shift: nine, viewerShift: null, group: null, from: "reply" }],
    ["empty item voids the group", "?g=0900-1800,,0900-1830&from=reply", { shift: null, viewerShift: null, group: null, from: "reply" }],
    ["trailing comma voids the group", "?g=0900-1800,&from=reply", { shift: null, viewerShift: null, group: null, from: "reply" }],
    ["spaces are not trimmed", "?g=0900-1800,%200900-1830&from=reply", { shift: null, viewerShift: null, group: null, from: "reply" }],
    ["percent-encoded commas are read", "?g=0900-1800%2C0900-1830&from=reply", { shift: null, viewerShift: null, group: [nine, later], from: "reply" }],
    ["empty g", "?g=&from=reply", { shift: null, viewerShift: null, group: null, from: "reply" }],
    ["first g wins", "?g=bad&g=0900-1800&from=reply", { shift: null, viewerShift: null, group: null, from: "reply" }],
  ];

  it.each(cases)("%s", (_name, search, expected) => {
    expect(parseShareParams(search)).toEqual(expected);
  });

  it("caps a group at SHARE_GROUP_MAX shifts", () => {
    const full = Array.from({ length: SHARE_GROUP_MAX }, () => "0900-1800").join(",");
    expect(decodeShiftGroup(full)).toHaveLength(SHARE_GROUP_MAX);
    expect(decodeShiftGroup(`${full},0900-1800`)).toBeNull();
  });

  it("reads exactly what buildShareUrl writes", () => {
    const share = new URL(buildShareUrl(base, "text", nine));
    expect(parseShareParams(share.search)).toEqual({ shift: nine, viewerShift: null, group: null, from: "share" });
    const reply = new URL(buildShareUrl(base, "image", later, { vs: nine }));
    expect(parseShareParams(reply.search)).toEqual({ shift: later, viewerShift: nine, group: null, from: "reply" });
  });
});

describe("buildShareText", () => {
  it("combines emoji, message and url", () => {
    const text = buildShareText({
      emoji: "🔥",
      message: "I'm off work in 2h!",
      url: "https://example.com/?utm_source=share",
    });
    expect(text).toBe("🔥 I'm off work in 2h! https://example.com/?utm_source=share");
  });
});

describe("platformShareUrl", () => {
  const text = "off work in 2h 🔥";
  const url = "https://example.com/?utm_source=share";
  const platforms: SharePlatform[] = [
    "x",
    "facebook",
    "whatsapp",
    "telegram",
    "line",
    "reddit",
    "weibo",
  ];

  it("returns a valid URL carrying the encoded site link for every platform", () => {
    for (const p of platforms) {
      const built = platformShareUrl[p](text, url);
      expect(() => new URL(built)).not.toThrow();
      expect(built).toContain(encodeURIComponent(url));
    }
  });

  it("targets the expected hosts", () => {
    expect(platformShareUrl.x(text, url)).toContain("twitter.com/intent/tweet");
    expect(platformShareUrl.facebook(text, url)).toContain("facebook.com/sharer");
    expect(platformShareUrl.whatsapp(text, url)).toContain("wa.me");
    expect(platformShareUrl.telegram(text, url)).toContain("t.me/share");
    expect(platformShareUrl.line(text, url)).toContain("line.me");
    expect(platformShareUrl.reddit(text, url)).toContain("reddit.com/submit");
    expect(platformShareUrl.weibo(text, url)).toContain("weibo.com/share");
  });
});

describe("moods", () => {
  it("every mood has an emoji, label key and >=2 gradient stops", () => {
    for (const m of moods) {
      expect(m.emoji.length).toBeGreaterThan(0);
      expect(m.labelKey).toMatch(/^mood/);
      expect(m.gradient.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("getMood falls back to the default for unknown ids", () => {
    expect(getMood("nope")).toBe(defaultMood);
    expect(getMood(null)).toBe(defaultMood);
    expect(getMood("firedUp").emoji).toBe("🔥");
  });
});

describe("analytics event allowlist", () => {
  it("accepts exactly the declared events", () => {
    for (const e of trackedEvents) expect(isTrackedEvent(e)).toBe(true);
  });

  it("rejects anything else, so the public endpoint cannot write arbitrary keys", () => {
    for (const bad of [
      "",
      " ",
      "share_land ",
      "SHARE_LAND",
      "share_land; DROP",
      "e:2026-08-08:x",
      "__proto__",
      "a".repeat(200),
    ]) {
      expect(isTrackedEvent(bad)).toBe(false);
    }
  });

  it("keeps event names low-cardinality and key-safe", () => {
    for (const e of trackedEvents) {
      expect(e).toMatch(/^[a-z_]+$/);
      expect(e.length).toBeLessThanOrEqual(32);
    }
    expect(new Set(trackedEvents).size).toBe(trackedEvents.length);
  });
});
