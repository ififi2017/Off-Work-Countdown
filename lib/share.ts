// Pure share helpers: URL/UTM building, text composition, per-platform intent
// URLs, and Web Share API feature detection. Framework-free and free of site
// config: callers pass the URL a link should open, so every Web front end
// (classic and DoneAt 4.0 web) shares these rules.

export type ShareMedium = "text" | "image";

export type SharePlatform =
  | "x"
  | "facebook"
  | "whatsapp"
  | "telegram"
  | "line"
  | "reddit"
  | "weibo";

export interface Shift {
  start: string;
  end: string;
}

// 班次在 URL 里的紧凑表示："0900-1800"。
// 只编码上下班时间——薪资属于敏感信息，绝不进入可被转发的链接。
export function encodeShift({ start, end }: Shift): string {
  return `${start.replace(":", "")}-${end.replace(":", "")}`;
}

const SHIFT_PATTERN = /^([0-2]\d)([0-5]\d)-([0-2]\d)([0-5]\d)$/;

// 严格解析，任何不合法的输入一律返回 null 走默认值。链接来自外部转发，
// 必须当成不可信输入处理。
export function decodeShift(raw: string | null | undefined): Shift | null {
  if (!raw) return null;
  const m = SHIFT_PATTERN.exec(raw);
  if (!m) return null;

  const [, sh, sm, eh, em] = m;
  if (Number(sh) > 23 || Number(eh) > 23) return null;

  const start = `${sh}:${sm}`;
  const end = `${eh}:${em}`;
  // 起止相同无法构成班次，应用本身也会拒绝这种输入。
  if (start === end) return null;

  return { start, end };
}

/** Which share link opened the page. Only `share` and `reply` carry shifts. */
export type ShareLandingSource = "share" | "reply" | "share-plan";

export interface ShareUrlOptions {
  /**
   * A reply: the shift of the person the link goes back to. `s` is then the
   * replier and the link says `from=reply`. Ignored unless it is a valid shift.
   */
  vs?: Shift;
}

// Build the promoted site URL with UTM params so shares are measurable in analytics.
// `baseUrl` is where the link opens (the caller's site config, path included).
// 指向不带语言的地址：接收者会被带到他自己的语言版本。
// 带上班次后，对方打开即可直接看到同一个倒计时，而不是一个空表单。
// 链接里只有 s（和回传时的 vs）两组上下班时间，没有名字、心情或薪资。
export function buildShareUrl(
  baseUrl: string,
  medium: ShareMedium,
  shift?: Shift,
  options: ShareUrlOptions = {}
): string {
  const url = new URL(baseUrl);
  url.searchParams.set("utm_source", "share");
  url.searchParams.set("utm_medium", medium);
  url.searchParams.set("utm_campaign", "countdown");
  if (shift) {
    url.searchParams.set("s", encodeShift(shift));
    const vs = options.vs ? decodeShift(encodeShift(options.vs)) : null;
    if (vs) url.searchParams.set("vs", encodeShift(vs));
    url.searchParams.set("from", vs ? "reply" : "share");
  }
  return url.toString();
}

/** The `from` values a share link may carry. */
export const SHARE_FROM_VALUES = ["share", "reply", "share-plan"] as const;
export type ShareFrom = (typeof SHARE_FROM_VALUES)[number];

export interface ShareParams {
  /** `s`: the sender's shift (on a reply, the person replying). */
  shift: Shift | null;
  /** `vs`: the viewer's own shift, sent back in a reply. */
  viewerShift: Shift | null;
  /** `g`: every shift of a group comparison, in joining order. */
  group: Shift[] | null;
  from: ShareFrom | null;
}

/** The most shifts a `g` group link may carry. */
export const SHARE_GROUP_MAX = 24;

/**
 * Reads `g`: shifts in the compact form, separated by commas. All or nothing:
 * an empty value, an empty item, any item decodeShift rejects, or more than
 * SHARE_GROUP_MAX items gives null. Repeated shifts are kept (two people may
 * share hours).
 */
export function decodeShiftGroup(raw: string | null | undefined): Shift[] | null {
  if (!raw) return null;
  const items = raw.split(",");
  if (items.length > SHARE_GROUP_MAX) return null;
  const shifts: Shift[] = [];
  for (const item of items) {
    const shift = decodeShift(item);
    if (!shift) return null;
    shifts.push(shift);
  }
  return shifts;
}

/**
 * Reads the share parameters of a query string, field by field. This is the
 * reference the iOS and Android ports follow, so its rules are exact:
 *
 * - `search` may start with `?` or not; values are percent-decoded and `+`
 *   is a space (URLSearchParams / application/x-www-form-urlencoded).
 * - When a key repeats, only its first value counts.
 * - `s` and `vs` each go through decodeShift: anything it rejects (missing,
 *   empty, padded, out of range, zero length) is null.
 * - `g` goes through decodeShiftGroup: valid as a whole or null.
 * - `from` is exactly `share`, `reply` or `share-plan` (case-sensitive);
 *   anything else is null.
 * - The fields are independent: one invalid field never clears another, and
 *   other parameters (utm_*, unknown keys) are ignored.
 */
export function parseShareParams(search: string): ShareParams {
  const params = new URLSearchParams(search);
  const from = params.get("from");
  return {
    shift: decodeShift(params.get("s")),
    viewerShift: decodeShift(params.get("vs")),
    group: decodeShiftGroup(params.get("g")),
    from: (SHARE_FROM_VALUES as readonly string[]).includes(from ?? "") ? (from as ShareFrom) : null,
  };
}

export type ShareLanding =
  | { source: "share"; shift: Shift }
  | { source: "reply"; shift: Shift; vs: Shift }
  | { source: "share-plan" };

/**
 * Reads a share landing from the query string. Every value is untrusted: an
 * invalid `s` is no landing, and a reply whose `vs` is invalid opens as an
 * ordinary share of `s`.
 */
export function parseShareLanding(search: string): ShareLanding | null {
  const { shift, viewerShift, from } = parseShareParams(search);
  if (from === "share-plan") return { source: "share-plan" };
  if (!from || !shift) return null;
  return from === "reply" && viewerShift
    ? { source: "reply", shift, vs: viewerShift }
    : { source: "share", shift };
}

/** Every `from` value a share landing uses; these pages stay ad-free. */
export const SHARE_LANDING_SOURCES: readonly ShareLandingSource[] = SHARE_FROM_VALUES;

export const SHARE_IMAGE_FILENAME = "doneat.png";

/** 卡片上印的地址：去掉协议、查询和末尾斜杠。二维码仍编码完整带 UTM 的链接。 */
export function formatShareDisplayUrl(url: string): string {
  return url
    .replace(/^https?:\/\//, "")
    .replace(/[?#].*$/, "")
    .replace(/\/$/, "");
}

// Compose the text-share body: emoji + localized message + site URL.
export function buildShareText(params: {
  emoji: string;
  message: string;
  url: string;
}): string {
  return `${params.emoji} ${params.message} ${params.url}`.trim();
}

const enc = encodeURIComponent;

// Per-platform share intents. All carry text + URL only (no image file — the
// image is shared via the Web Share API / download / copy instead).
export const platformShareUrl: Record<
  SharePlatform,
  (text: string, url: string) => string
> = {
  x: (t, u) => `https://twitter.com/intent/tweet?text=${enc(t)}&url=${enc(u)}`,
  facebook: (t, u) =>
    `https://www.facebook.com/sharer/sharer.php?u=${enc(u)}&quote=${enc(t)}`,
  whatsapp: (t, u) => `https://wa.me/?text=${enc(`${t} ${u}`)}`,
  telegram: (t, u) => `https://t.me/share/url?url=${enc(u)}&text=${enc(t)}`,
  line: (t, u) =>
    `https://social-plugins.line.me/lineit/share?url=${enc(u)}&text=${enc(t)}`,
  reddit: (t, u) => `https://www.reddit.com/submit?url=${enc(u)}&title=${enc(t)}`,
  weibo: (t, u) =>
    `https://service.weibo.com/share/share.php?url=${enc(u)}&title=${enc(t)}`,
};

// Web Share API detection.
export function canNativeShare(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

// Level 2 Web Share (attach files, e.g. the generated image) — mobile mainly.
export function canNativeShareFiles(files: File[]): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };
  return (
    typeof nav.share === "function" &&
    typeof nav.canShare === "function" &&
    nav.canShare({ files })
  );
}
