import QRCode from "qrcode";
import type { Mood } from "./moods";
import { formatShareDisplayUrl } from "./share";

// Client-side share-image generator. Draws a polished card on an offscreen
// <canvas> (2x DPR for retina crispness) with the mood gradient, emoji,
// countdown text, an optional progress bar, plus the site logo, QR code and URL.
// Never draws salary/earnings — it only receives the values passed below.

export type ShareFormat = "square" | "story";

export interface ShareImageOptions {
  timeLeft: string;
  headline: string;
  siteName: string;
  url: string; // encoded into the QR and shown as text
  mood: Mood;
  format: ShareFormat;
  progress?: number; // 0-100, optional thin bar
  logoSrc?: string;
}

export interface ShareImageResult {
  blob: Blob;
  objectUrl: string;
  width: number;
  height: number;
}

const SANS =
  '-apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const EMOJI_FONT =
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

interface Layout {
  w: number;
  h: number;
  panel: { x: number; y: number; w: number; h: number; r: number };
  emojiY: number;
  emojiSize: number;
  headlineY: number;
  headlineSize: number;
  timeY: number;
  timeStartSize: number;
  timeMaxWidth: number;
  bar: { x: number; y: number; w: number; h: number } | null;
  logo: { x: number; y: number; r: number };
  nameX: number;
  nameSize: number;
  qr: { x: number; y: number; size: number };
  urlY: number;
  urlSize: number;
}

const LAYOUTS: Record<ShareFormat, Layout> = {
  square: {
    w: 1080,
    h: 1080,
    panel: { x: 90, y: 150, w: 900, h: 620, r: 48 },
    emojiY: 300,
    emojiSize: 168,
    headlineY: 440,
    headlineSize: 46,
    timeY: 560,
    timeStartSize: 116,
    timeMaxWidth: 760,
    bar: { x: 200, y: 680, w: 680, h: 16 },
    logo: { x: 150, y: 905, r: 44 },
    nameX: 214,
    nameSize: 38,
    qr: { x: 812, y: 838, size: 150 },
    urlY: 1012,
    urlSize: 30,
  },
  story: {
    w: 1080,
    h: 1920,
    panel: { x: 90, y: 430, w: 900, h: 800, r: 56 },
    emojiY: 640,
    emojiSize: 210,
    headlineY: 830,
    headlineSize: 54,
    timeY: 990,
    timeStartSize: 132,
    timeMaxWidth: 780,
    bar: { x: 200, y: 1130, w: 680, h: 18 },
    logo: { x: 160, y: 1580, r: 50 },
    nameX: 236,
    nameSize: 44,
    qr: { x: 790, y: 1500, size: 170 },
    urlY: 1740,
    urlSize: 34,
  },
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawSoftBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  alpha: number
) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, `rgba(255,255,255,${alpha})`);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startPx: number,
  weight: string
): number {
  let size = startPx;
  while (size > 28) {
    ctx.font = `${weight} ${size}px ${SANS}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 4;
  }
  return size;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("canvas.toBlob returned null"));
    }, "image/png");
  });
}

export async function generateShareImage(
  opts: ShareImageOptions
): Promise<ShareImageResult> {
  const L = LAYOUTS[opts.format];
  const dpr = 2;

  const canvas = document.createElement("canvas");
  canvas.width = L.w * dpr;
  canvas.height = L.h * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  ctx.scale(dpr, dpr);

  // Make sure any web fonts are ready before measuring/drawing text.
  try {
    await document.fonts?.ready;
  } catch {
    // ignore — falls back to system fonts
  }

  // Generate the QR (dark on white) and load the logo + mood emoji up front.
  const [qrDataUrl, logo, emojiImg] = await Promise.all([
    QRCode.toDataURL(opts.url, {
      margin: 1,
      width: 320,
      color: { dark: "#111827", light: "#ffffff" },
    }),
    loadImage(opts.logoSrc ?? "/icon-512x512.png").catch(() => null),
    loadImage(`/emoji/${opts.mood.code}.png`).catch(() => null),
  ]);
  const qrImg = await loadImage(qrDataUrl).catch(() => null);

  // 1) Mood gradient background
  const grad = ctx.createLinearGradient(0, 0, L.w, L.h);
  const stops = opts.mood.gradient;
  stops.forEach((c, i) =>
    grad.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), c)
  );
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, L.w, L.h);

  // 2) Decorative soft light
  drawSoftBlob(ctx, L.w * 0.82, L.h * 0.12, L.w * 0.55, 0.18);
  drawSoftBlob(ctx, L.w * 0.1, L.h * 0.92, L.w * 0.5, 0.1);

  // 3) Translucent "glass" panel
  ctx.save();
  roundRectPath(ctx, L.panel.x, L.panel.y, L.panel.w, L.panel.h, L.panel.r);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // 4) Emoji — bundled PNG for reliable rendering across devices (system emoji
  //    do not rasterize to canvas on iOS Safari). Fall back to text if missing.
  if (emojiImg) {
    const size = L.emojiSize;
    ctx.drawImage(emojiImg, L.w / 2 - size / 2, L.emojiY - size / 2, size, size);
  } else {
    ctx.font = `${L.emojiSize}px ${EMOJI_FONT}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(opts.mood.emoji, L.w / 2, L.emojiY);
  }

  // 5) Headline (localized "Off work in")
  ctx.font = `600 ${L.headlineSize}px ${SANS}`;
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fillText(opts.headline, L.w / 2, L.headlineY);

  // 6) Countdown time (auto-fit, with a soft shadow for legibility)
  const timeSize = fitFontSize(ctx, opts.timeLeft, L.timeMaxWidth, L.timeStartSize, "800");
  ctx.font = `800 ${timeSize}px ${SANS}`;
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(0,0,0,0.18)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillText(opts.timeLeft, L.w / 2, L.timeY);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // 7) Optional progress bar
  if (L.bar && typeof opts.progress === "number") {
    const p = Math.max(0, Math.min(100, opts.progress)) / 100;
    roundRectPath(ctx, L.bar.x, L.bar.y, L.bar.w, L.bar.h, L.bar.h / 2);
    ctx.fillStyle = "rgba(255,255,255,0.3)";
    ctx.fill();
    if (p > 0) {
      roundRectPath(ctx, L.bar.x, L.bar.y, Math.max(L.bar.h, L.bar.w * p), L.bar.h, L.bar.h / 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    }
  }

  // 8) Footer — logo + site name (left).
  // 新图标本身是圆角方，再裁成正圆会切掉四角，看起来像旧圆形标。
  if (logo) {
    const size = L.logo.r * 2;
    const x = L.logo.x - L.logo.r;
    const y = L.logo.y - L.logo.r;
    ctx.save();
    roundRectPath(ctx, x, y, size, size, size * 0.22);
    ctx.clip();
    ctx.drawImage(logo, x, y, size, size);
    ctx.restore();
  }
  ctx.textAlign = "left";
  ctx.font = `700 ${L.nameSize}px ${SANS}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(opts.siteName, L.nameX, L.logo.y);

  // Footer — QR (white rounded backing) + URL (right/bottom)
  if (qrImg) {
    ctx.save();
    roundRectPath(ctx, L.qr.x - 14, L.qr.y - 14, L.qr.size + 28, L.qr.size + 28, 20);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.drawImage(qrImg, L.qr.x, L.qr.y, L.qr.size, L.qr.size);
    ctx.restore();
  }

  // URL text: clean display (drop protocol, query/UTM and trailing slash);
  // the full tracked URL still lives in the QR code above.
  const prettyUrl = formatShareDisplayUrl(opts.url);
  ctx.textAlign = "center";
  ctx.font = `500 ${L.urlSize}px ${SANS}`;
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillText(prettyUrl, L.w / 2, L.urlY);

  const blob = await canvasToBlob(canvas);
  return {
    blob,
    objectUrl: URL.createObjectURL(blob),
    width: L.w,
    height: L.h,
  };
}

// ---------------------------------------------------------------------------
// 回传用的两格比较卡（1080×1350）。奶油底、梅紫字、橘色水位，与分享落地页
// 同一套 4.0 配色。只画两个下班时间和剩余时间，不画薪资、名字或班次以外的东西。

export interface CompareImageTile {
  label: string;
  /** "2:18" */
  time: string;
  /** "Off at 18:00" */
  caption: string;
  /** 0–100 */
  progress: number;
}

export interface CompareImageOptions {
  headline: string;
  /** Mood emoji drawn after the headline, from the bundled PNG set. */
  mood: Mood;
  /** Left to right in reading order: the other person first, then me. */
  tiles: [CompareImageTile, CompareImageTile];
  footer: string;
  url: string;
  rtl?: boolean;
}

const CREAM = "#FFF1D8";
const PLUM = "#2B1935";
const WATER = "#F97316";
const MARK_ORANGE = "#F45A1E";

/** The DoneAt mark (1024 viewBox), drawn with Path2D so it stays crisp. */
function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 1024, size / 1024);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = MARK_ORANGE;
  ctx.lineWidth = 110;
  ctx.stroke(new Path2D("M415 793.8A298 298 0 1 1 804.5 568.9"));
  ctx.strokeStyle = PLUM;
  ctx.lineWidth = 88;
  ctx.stroke(new Path2D("M512 347V512l61 105.7"));
  ctx.fillStyle = MARK_ORANGE;
  ctx.beginPath();
  ctx.arc(664.5, 776.1, 86, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Splits into at most two lines, shrinking the font until it fits. */
function wrapTwoLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startPx: number,
  minPx: number,
  weight: string
): { size: number; lines: string[] } {
  const spaced = /\s/.test(text.trim());
  const tokens = spaced ? text.trim().split(/\s+/) : Array.from(text);
  const joiner = spaced ? " " : "";
  for (let size = startPx; size >= minPx; size -= 4) {
    ctx.font = `${weight} ${size}px ${SANS}`;
    const lines: string[] = [];
    let line = "";
    for (const token of tokens) {
      const next = line ? line + joiner + token : token;
      if (ctx.measureText(next).width <= maxWidth || !line) line = next;
      else {
        lines.push(line);
        line = token;
      }
    }
    if (line) lines.push(line);
    if (lines.length <= 2 && lines.every((l) => ctx.measureText(l).width <= maxWidth)) {
      return { size, lines };
    }
  }
  ctx.font = `${weight} ${minPx}px ${SANS}`;
  return { size: minPx, lines: [text] };
}

export async function generateCompareImage(opts: CompareImageOptions): Promise<ShareImageResult> {
  const W = 1080;
  const H = 1350;
  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  ctx.scale(dpr, dpr);
  try {
    await document.fonts?.ready;
  } catch {
    // system fonts
  }
  const emojiImg = await loadImage(`/emoji/${opts.mood.code}.png`).catch(() => null);
  const rtl = Boolean(opts.rtl);
  // Mirror a box's x for right-to-left layouts.
  const mx = (x: number, w = 0) => (rtl ? W - x - w : x);
  const pad = 72;

  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);

  // Brand: mark + name.
  const markSize = 92;
  drawMark(ctx, mx(pad, markSize), pad, markSize);
  ctx.fillStyle = PLUM;
  ctx.textBaseline = "middle";
  ctx.font = `800 56px ${SANS}`;
  ctx.textAlign = rtl ? "right" : "left";
  ctx.fillText("DoneAt", rtl ? W - pad - markSize - 24 : pad + markSize + 24, pad + markSize / 2);

  // Headline + emoji.
  const emojiSize = 104;
  const headMax = W - pad * 2 - emojiSize - 20;
  const head = wrapTwoLines(ctx, opts.headline, headMax, 100, 60, "900");
  ctx.font = `900 ${head.size}px ${SANS}`;
  ctx.textBaseline = "alphabetic";
  const lineH = head.size * 1.18;
  const headTop = 250;
  head.lines.forEach((line, i) => {
    ctx.fillText(line, rtl ? W - pad : pad, headTop + head.size + i * lineH);
  });
  const lastLine = head.lines[head.lines.length - 1] ?? "";
  const lastW = ctx.measureText(lastLine).width;
  const emojiY = headTop + head.size + (head.lines.length - 1) * lineH - head.size * 0.82;
  const emojiX = rtl ? W - pad - lastW - 20 - emojiSize : pad + lastW + 20;
  if (emojiImg) {
    ctx.drawImage(emojiImg, emojiX, emojiY, emojiSize, emojiSize);
  } else {
    ctx.font = `${emojiSize * 0.86}px ${EMOJI_FONT}`;
    ctx.fillText(opts.mood.emoji, emojiX, emojiY + emojiSize * 0.86);
  }

  // Two tiles.
  const tilesTop = 540;
  const gap = 40;
  const tileW = (W - pad * 2 - gap) / 2;
  const tileH = 560;
  const radius = 56;
  const border = 8;
  opts.tiles.forEach((tile, i) => {
    const x = mx(pad + i * (tileW + gap), tileW);
    ctx.save();
    roundRectPath(ctx, x, tilesTop, tileW, tileH, radius);
    ctx.clip();
    const level = Math.max(0, Math.min(100, tile.progress)) / 100;
    ctx.fillStyle = WATER;
    ctx.fillRect(x, tilesTop + tileH * (1 - level), tileW, tileH * level);
    ctx.restore();
    roundRectPath(ctx, x + border / 2, tilesTop + border / 2, tileW - border, tileH - border, radius - border / 2);
    ctx.lineWidth = border;
    ctx.strokeStyle = PLUM;
    ctx.stroke();

    ctx.fillStyle = PLUM;
    ctx.textAlign = rtl ? "right" : "left";
    const tx = rtl ? x + tileW - 44 : x + 44;
    ctx.textBaseline = "top";
    ctx.font = `700 50px ${SANS}`;
    ctx.fillText(tile.label, tx, tilesTop + 36, tileW - 88);
    ctx.textBaseline = "alphabetic";
    const size = fitFontSize(ctx, tile.time, tileW - 88, 112, "800");
    ctx.font = `800 ${size}px ${SANS}`;
    ctx.fillText(tile.time, tx, tilesTop + tileH - 44, tileW - 88);
    ctx.textBaseline = "top";
    ctx.font = `700 46px ${SANS}`;
    ctx.fillText(tile.caption, rtl ? x + tileW - 8 : x + 8, tilesTop + tileH + 26, tileW - 16);
  });

  // Footer.
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 44px ${SANS}`;
  ctx.fillStyle = PLUM;
  ctx.textAlign = rtl ? "right" : "left";
  ctx.fillText(opts.footer, rtl ? W - pad : pad, H - pad);
  ctx.textAlign = rtl ? "left" : "right";
  ctx.fillText(formatShareDisplayUrl(opts.url), rtl ? pad : W - pad, H - pad);

  const blob = await canvasToBlob(canvas);
  return { blob, objectUrl: URL.createObjectURL(blob), width: W, height: H };
}
