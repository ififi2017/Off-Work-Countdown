"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { track } from "@vercel/analytics";
import {
  SiX,
  SiFacebook,
  SiWhatsapp,
  SiTelegram,
  SiLine,
  SiReddit,
  SiSinaweibo,
} from "@icons-pack/react-simple-icons";
import { Download, Share2, Copy, Check, Image as ImageIcon, Type, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { moods, getMood } from "@/lib/moods";
import {
  buildShareUrl,
  buildShareText,
  platformShareUrl,
  canNativeShare,
  canNativeShareFiles,
  formatShareDisplayUrl,
  SHARE_IMAGE_FILENAME,
  type SharePlatform,
  type Shift,
} from "@/lib/share";
import {
  generateCompareImage,
  generateShareImage,
  type CompareImageTile,
  type ShareFormat,
} from "@/lib/shareImage";
import { siteConfig } from "@/config/site";
import type { TrackedEvent } from "@/lib/analytics-events";
import { track as trackAggregate } from "@/lib/track";

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  timeLeft: string;
  progress: number;
  isOff: boolean;
  shift: Shift;
  desktop?: boolean;
  /**
   * Replying from a share landing: the image becomes the two-tile comparison
   * card and the link carries the other person's shift as `vs`.
   */
  reply?: ShareReply;
}

export interface ShareReply {
  /** The shift being replied to; `shift` is the replier's own. */
  vs: Shift;
  /** One line with the result, e.g. "I'm off at 18:30, 30 min after you". */
  message: string;
  /** The card's headline, e.g. "I'm off 30 min after you". */
  headline: string;
  tiles: [CompareImageTile, CompareImageTile];
  footer: string;
  rtl?: boolean;
  /** Mood the card starts with; the visitor can still pick another. */
  moodId: string;
  /** Dialog title, e.g. "Send it back". */
  title: string;
}

const MOOD_STORAGE_KEY = "shareMood";
const IMAGE_FILENAME = SHARE_IMAGE_FILENAME;

type ImageState = {
  loading: boolean;
  url: string | null;
  blob: Blob | null;
  error: boolean;
};

type ShareBreakdown = Extract<
  TrackedEvent,
  `share_image_${string}` | `share_text_${string}`
>;

/** 计一次分享：总数 share_action 加上「内容 × 方式」细分，两者之和保持一致。 */
function trackShare(kind: ShareBreakdown) {
  trackAggregate("share_action");
  trackAggregate(kind);
}

const PLATFORMS: { id: SharePlatform; Icon: typeof SiX; label: string }[] = [
  { id: "x", Icon: SiX, label: "X" },
  { id: "facebook", Icon: SiFacebook, label: "Facebook" },
  { id: "whatsapp", Icon: SiWhatsapp, label: "WhatsApp" },
  { id: "telegram", Icon: SiTelegram, label: "Telegram" },
  { id: "line", Icon: SiLine, label: "LINE" },
  { id: "reddit", Icon: SiReddit, label: "Reddit" },
  { id: "weibo", Icon: SiSinaweibo, label: "Weibo" },
];

export function ShareDialog({
  open,
  onOpenChange,
  timeLeft,
  progress,
  isOff,
  shift,
  desktop = false,
  reply,
}: ShareDialogProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"image" | "text">("image");
  const [moodId, setMoodId] = useState(moods[0].id);
  const [format, setFormat] = useState<ShareFormat>("square");
  const [img, setImg] = useState<ImageState>({
    loading: true,
    url: null,
    blob: null,
    error: false,
  });
  const [copied, setCopied] = useState<"image" | "text" | null>(null);
  const urlRef = useRef<string | null>(null);

  const mood = getMood(moodId);
  const siteName = siteConfig.brandName;

  // The countdown ticks every second, but the share image is a snapshot — keep
  // the latest values in refs so ticking doesn't re-trigger image generation.
  const timeLeftRef = useRef(timeLeft);
  timeLeftRef.current = timeLeft;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const replyRef = useRef(reply);
  replyRef.current = reply;
  const replyVs = reply ? `${reply.vs.start}-${reply.vs.end}` : "";

  // Restore last-used mood. A reply starts from a mood that fits its result.
  useEffect(() => {
    if (replyRef.current) {
      setMoodId(getMood(replyRef.current.moodId).id);
      return;
    }
    try {
      const saved = localStorage.getItem(MOOD_STORAGE_KEY);
      if (saved) setMoodId(getMood(saved).id);
    } catch {
      // ignore
    }
  }, []);

  // Share text (with URL) for copy / native share, and the message-only variant
  // (emoji + line, no URL) for platform intent builders that append the URL.
  const shareUrl = useMemo(
    () => buildShareUrl(siteConfig.shareUrl, "text", shift, { vs: replyRef.current?.vs }),
    [shift.start, shift.end, replyVs] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const message = reply
    ? reply.message
    : isOff
      ? t("shareOffWorkText")
      : t("shareText", { time: timeLeft });
  const textWithEmoji = `${mood.emoji} ${message}`;
  const fullText = buildShareText({ emoji: mood.emoji, message, url: shareUrl });

  // Regenerate the image whenever inputs change (image tab only).
  useEffect(() => {
    if (!open || tab !== "image") return;
    let cancelled = false;
    // Keep the previous image visible while regenerating so the preview box
    // doesn't flash empty or change height when switching mood/format.
    setImg((prev) => ({ ...prev, loading: true, error: false }));

    const replying = replyRef.current;
    (replying
      ? generateCompareImage({
          headline: replying.headline,
          mood,
          tiles: replying.tiles,
          footer: replying.footer,
          url: buildShareUrl(siteConfig.shareUrl, "image", shift, { vs: replying.vs }),
          rtl: replying.rtl,
        })
      : generateShareImage({
      timeLeft: isOff ? t("offWorkTime") : timeLeftRef.current,
      headline: isOff ? "" : t("shareImageHeadline"),
      siteName,
      url: buildShareUrl(siteConfig.shareUrl, "image", shift),
      mood,
      format,
      progress: progressRef.current,
      logoSrc: "/icon-512x512.png",
    }))
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.objectUrl);
          return;
        }
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = res.objectUrl;
        setImg({ loading: false, url: res.objectUrl, blob: res.blob, error: false });
      })
      .catch(() => {
        if (!cancelled) setImg({ loading: false, url: null, blob: null, error: true });
      });

    return () => {
      cancelled = true;
    };
    // Intentionally excludes timeLeft/progress (read via refs) so the per-second
    // countdown tick does not regenerate the image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, moodId, format, isOff, shift.start, shift.end, replyVs, reply?.headline]);

  // Revoke the object URL on unmount.
  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const flash = useCallback((which: "image" | "text") => {
    setCopied(which);
    setTimeout(() => setCopied(null), 1600);
  }, []);

  const chooseMood = (id: string) => {
    setMoodId(id);
    try {
      localStorage.setItem(MOOD_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    if (!img.url) return;
    const a = document.createElement("a");
    a.href = img.url;
    a.download = IMAGE_FILENAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
    track("share", { platform: "download", mood: moodId, type: "image" });
    trackShare("share_image_download");
  };

  const handleNativeShareImage = async () => {
    if (!img.blob) return;
    const file = new File([img.blob], IMAGE_FILENAME, { type: "image/png" });
    if (canNativeShareFiles([file])) {
      try {
        await navigator.share({ files: [file], text: fullText, title: siteName });
        track("share", { platform: "native", mood: moodId, type: "image" });
        trackShare("share_image_native");
      } catch {
        // user cancelled — no-op
      }
    } else {
      handleDownload();
    }
  };

  const canCopyImage =
    typeof window !== "undefined" &&
    typeof ClipboardItem !== "undefined" &&
    !!navigator.clipboard?.write;

  const handleCopyImage = async () => {
    if (!img.blob || !canCopyImage) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ [img.blob.type]: img.blob }),
      ]);
      flash("image");
      track("share", { platform: "copy-image", mood: moodId, type: "image" });
      trackShare("share_image_copy");
    } catch {
      // ignore
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(fullText);
      flash("text");
      track("share", { platform: "copy-text", mood: moodId, type: "text" });
      trackShare("share_text_copy");
    } catch {
      // ignore
    }
  };

  const handleNativeShareText = async () => {
    if (!canNativeShare()) return;
    try {
      await navigator.share({ text: fullText, title: siteName });
      track("share", { platform: "native", mood: moodId, type: "text" });
      trackShare("share_text_native");
    } catch {
      // cancelled
    }
  };

  const handlePlatform = async (id: SharePlatform) => {
    const url = platformShareUrl[id](textWithEmoji, shareUrl);
    try {
      if (desktop) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(url);
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
      track("share", { platform: id, mood: moodId, type: tab });
      trackShare(tab === "image" ? "share_image_platform" : "share_text_platform");
    } catch {
      // A blocked system browser should not close or break the share dialog.
    }
  };

  // 网页版分享面板。桌面窗口空间固定、另有一套紧凑排布（下方），这里只重排
  // 网页版：预览是主角，操作收成一个主按钮加两个安静的图标按钮，平台在底栏。
  if (!desktop) {
    const segment = (selected: boolean) =>
      `flex h-9 items-center justify-center gap-2 rounded-[0.6rem] text-sm font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
        selected
          ? "bg-white text-gray-950 shadow-sm dark:bg-white/[0.14] dark:text-white"
          : "text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
      }`;
    const iconButton =
      "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-black/[0.08] bg-white text-gray-700 transition-colors hover:bg-gray-50 hover:text-gray-950 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-gray-200 dark:hover:bg-white/[0.08]";
    const primaryButton =
      "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gray-950 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-black disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2 dark:bg-white dark:text-gray-950 dark:hover:bg-gray-100 dark:focus-visible:ring-offset-gray-900";

    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[26.5rem] gap-0 overflow-y-auto [&>*]:min-w-0 rounded-[1.75rem] border-black/[0.06] p-0 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_40px_100px_-30px_rgba(15,23,42,0.45)] dark:border-white/[0.08] dark:bg-gray-900 dark:shadow-[0_40px_100px_-30px_rgba(0,0,0,0.8)] sm:rounded-[1.75rem] [&>button]:right-5 [&>button]:top-6 [&>button]:rounded-full [&>button]:p-1">
          <div className="px-6 pt-6">
            <DialogHeader className="space-y-0 text-start sm:text-start">
              <DialogTitle className="pe-8 text-lg font-semibold tracking-tight">
                {reply ? reply.title : t("shareTitle")}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t("shareTitle")}
              </DialogDescription>
            </DialogHeader>

            <div
              role="tablist"
              className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-white/[0.06]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "image"}
                onClick={() => setTab("image")}
                className={segment(tab === "image")}
              >
                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                {t("shareTabImage")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "text"}
                onClick={() => setTab("text")}
                className={segment(tab === "text")}
              >
                <Type className="h-4 w-4" aria-hidden="true" />
                {t("shareTabText")}
              </button>
            </div>
          </div>

          {/* 预览台：图片和文字共用同一块、同一高度，切换时面板不跳。 */}
          <div className="px-6 pt-4">
            <div className="relative flex h-[17.5rem] items-center justify-center overflow-hidden rounded-2xl bg-gray-100 ring-1 ring-inset ring-black/[0.04] dark:bg-black/30 dark:ring-white/[0.06]">
              {tab === "image" ? (
                <>
                  {img.url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={img.url}
                      alt={t("shareTitle")}
                      // 图往上让出底部版式切换的位置，两者不重叠。
                      className={`${reply ? "" : "-mt-9 "}w-auto rounded-xl shadow-[0_18px_40px_-16px_rgba(15,23,42,0.45)] transition-opacity duration-200 ${
                        reply ? "max-h-[84%]" : format === "story" ? "max-h-[72%]" : "max-h-[66%]"
                      } ${img.loading ? "opacity-60" : "opacity-100"}`}
                    />
                  )}
                  {img.loading && !img.url && (
                    <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-hidden="true" />
                  )}
                  {!img.url && !img.loading && (
                    <span className="text-sm text-gray-400">—</span>
                  )}
                  {/* 版式切换贴在预览台底部，改的就是它上面这张图。回传卡只有一种版式。 */}
                  {!reply && <div className="absolute inset-x-0 bottom-3 flex justify-center">
                    <div className="inline-flex gap-0.5 rounded-full bg-white/85 p-0.5 shadow-sm ring-1 ring-black/[0.05] backdrop-blur-md dark:bg-gray-900/80 dark:ring-white/[0.08]">
                      {(["square", "story"] as ShareFormat[]).map((f) => (
                        <button
                          key={f}
                          type="button"
                          aria-pressed={format === f}
                          onClick={() => setFormat(f)}
                          className={`h-7 rounded-full px-3 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
                            format === f
                              ? "bg-gray-950 text-white dark:bg-white dark:text-gray-950"
                              : "text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                          }`}
                        >
                          {f === "square" ? t("shareFormatSquare") : t("shareFormatStory")}
                        </button>
                      ))}
                    </div>
                  </div>}
                </>
              ) : (
                // 文字预览做成一条将要发出去的消息，而不是一个只读输入框。
                <div className="flex h-full w-full min-w-0 items-end justify-end p-5">
                  <p className="min-w-0 max-w-[88%] select-text break-words rounded-[1.25rem] rounded-ee-md bg-gray-950 px-4 py-3 text-[0.9rem] leading-6 text-white shadow-sm dark:bg-white dark:text-gray-950">
                    {textWithEmoji}
                    <span className="mt-1 block truncate text-xs opacity-60">
                      {formatShareDisplayUrl(shareUrl)}
                    </span>
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 心情 */}
          <div className="px-6 pt-5">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
              {t("shareMoodLabel")}
            </p>
            <div className="mt-2 flex justify-between gap-1">
              {moods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => chooseMood(m.id)}
                  title={t(m.labelKey)}
                  aria-label={t(m.labelKey)}
                  aria-pressed={m.id === moodId}
                  className={`flex h-10 w-10 items-center justify-center rounded-full text-[1.35rem] transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
                    m.id === moodId
                      ? "scale-110 bg-white shadow-[0_4px_14px_-4px_rgba(15,23,42,0.3)] ring-1 ring-black/[0.06] dark:bg-white/[0.14] dark:ring-white/[0.1]"
                      : "opacity-60 grayscale-[35%] hover:bg-gray-100 hover:opacity-100 hover:grayscale-0 dark:hover:bg-white/[0.06]"
                  }`}
                >
                  {m.emoji}
                </button>
              ))}
            </div>
          </div>

          {/* 操作：一个主按钮，其余是安静的图标按钮。 */}
          <div className="flex gap-2 px-6 pt-5">
            {tab === "image" ? (
              <>
                <button
                  type="button"
                  onClick={handleNativeShareImage}
                  disabled={!img.blob}
                  className={primaryButton}
                >
                  {canNativeShare() ? (
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                  {canNativeShare() ? t("shareNative") : t("shareDownload")}
                </button>
                {canNativeShare() && (
                  <button
                    type="button"
                    onClick={handleDownload}
                    disabled={!img.url}
                    title={t("shareDownload")}
                    aria-label={t("shareDownload")}
                    className={iconButton}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                {canCopyImage && (
                  <button
                    type="button"
                    onClick={handleCopyImage}
                    disabled={!img.blob}
                    title={t("shareCopyImage")}
                    aria-label={t("shareCopyImage")}
                    className={iconButton}
                  >
                    {copied === "image" ? (
                      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                )}
              </>
            ) : (
              <>
                <button type="button" onClick={handleCopyText} className={primaryButton}>
                  {copied === "text" ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  {copied === "text" ? t("shareCopied") : t("shareCopyText")}
                </button>
                {canNativeShare() && (
                  <button
                    type="button"
                    onClick={handleNativeShareText}
                    title={t("shareNative")}
                    aria-label={t("shareNative")}
                    className={iconButton}
                  >
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </>
            )}
          </div>

          {/* 平台底栏 + 隐私说明 */}
          <div className="mt-6 border-t border-black/[0.06] bg-gray-50/70 px-6 pb-5 pt-4 dark:border-white/[0.06] dark:bg-white/[0.02]">
            <div className="flex justify-between gap-1">
              {PLATFORMS.map(({ id, Icon, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => void handlePlatform(id)}
                  title={label}
                  aria-label={label}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-gray-600 ring-1 ring-black/[0.06] transition-all hover:-translate-y-0.5 hover:text-gray-950 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:bg-white/[0.06] dark:text-gray-300 dark:ring-white/[0.08] dark:hover:text-white"
                >
                  <Icon className="h-[1.1rem] w-[1.1rem]" />
                </button>
              ))}
            </div>
            <p className="mt-3 text-center text-xs text-gray-500 dark:text-gray-400">
              {t("sharePrivacyNote")}
            </p>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-tauri-drag-region={desktop ? "false" : undefined}
        className={`${
          desktop
            ? "inset-0 left-0 top-0 h-screen max-h-none w-screen max-w-none translate-x-0 translate-y-0 gap-1.5 overflow-hidden rounded-none border-0 px-4 pb-3 pt-9 shadow-none sm:max-w-none sm:rounded-none [&>button]:right-3 [&>button]:top-3"
            : "gap-3 overflow-y-auto p-4 sm:max-w-md sm:gap-4 sm:p-6"
        }`}
      >
        <DialogHeader className={desktop ? "space-y-0" : undefined}>
          <DialogTitle className={desktop ? "text-base" : undefined}>
            {t("shareTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("shareTitle")}
          </DialogDescription>
        </DialogHeader>

        {/* Tabs: image / text */}
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => setTab("image")}
            className={`flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors ${
              desktop ? "py-1" : "py-1.5"
            } ${
              tab === "image"
                ? "bg-background shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ImageIcon className="h-4 w-4" /> {t("shareTabImage")}
          </button>
          <button
            type="button"
            onClick={() => setTab("text")}
            className={`flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors ${
              desktop ? "py-1" : "py-1.5"
            } ${
              tab === "text"
                ? "bg-background shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Type className="h-4 w-4" /> {t("shareTabText")}
          </button>
        </div>

        {/* Mood picker */}
        <div>
          <p
            className={`${desktop ? "mb-1" : "mb-2"} text-xs font-medium text-muted-foreground`}
          >
            {t("shareMoodLabel")}
          </p>
          <div
            className={`flex flex-wrap justify-center ${desktop ? "gap-1.5" : "gap-2"}`}
          >
            {moods.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => chooseMood(m.id)}
                title={t(m.labelKey)}
                aria-label={t(m.labelKey)}
                aria-pressed={m.id === moodId}
                className={`flex items-center justify-center rounded-lg transition-transform hover:scale-110 ${
                  desktop ? "h-8 w-8 text-xl" : "h-10 w-10 text-2xl"
                } ${
                  m.id === moodId
                    ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                    : "bg-muted"
                }`}
              >
                {m.emoji}
              </button>
            ))}
          </div>
        </div>

        {tab === "image" ? (
          <div className={desktop ? "space-y-2" : "space-y-3"}>
            {/* Format toggle */}
            <div className="flex gap-2">
              {(["square", "story"] as ShareFormat[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`flex-1 rounded-md border text-sm transition-colors ${
                    desktop ? "py-1" : "py-1.5"
                  } ${
                    format === f
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-input text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f === "square" ? t("shareFormatSquare") : t("shareFormatStory")}
                </button>
              ))}
            </div>

            {/* Preview — fixed height (per breakpoint) so switching mood/format never shifts layout */}
            <div
              className={`relative flex items-center justify-center overflow-hidden rounded-lg bg-muted/40 p-2 ${
                desktop ? "h-24" : "h-[240px] sm:h-[300px]"
              }`}
            >
              {img.url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={img.url}
                  alt={t("shareTitle")}
                  className="max-h-full w-auto rounded-lg shadow-md"
                />
              )}
              {img.loading && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/40">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
              )}
              {!img.url && !img.loading && (
                <span className="text-sm text-muted-foreground">—</span>
              )}
            </div>

            {/* Image actions */}
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleNativeShareImage} className={`flex-1 gap-2 ${desktop ? "h-8" : ""}`} disabled={!img.blob}>
                <Share2 className="h-4 w-4" />
                {canNativeShare() ? t("shareNative") : t("shareDownload")}
              </Button>
              <Button variant="outline" size="icon" className={desktop ? "h-8 w-8" : undefined} onClick={handleDownload} disabled={!img.url} title={t("shareDownload")} aria-label={t("shareDownload")}>
                <Download className="h-4 w-4" />
              </Button>
              {canCopyImage && (
                <Button variant="outline" size="icon" className={desktop ? "h-8 w-8" : undefined} onClick={handleCopyImage} disabled={!img.blob} title={t("shareCopyImage")} aria-label={t("shareCopyImage")}>
                  {copied === "image" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              readOnly
              value={fullText}
              rows={4}
              className="w-full resize-none rounded-md border bg-background p-3 text-sm dark:border-gray-700"
            />
            <div className="flex gap-2">
              {canNativeShare() && (
                <Button onClick={handleNativeShareText} className="flex-1 gap-2">
                  <Share2 className="h-4 w-4" /> {t("shareNative")}
                </Button>
              )}
              <Button
                variant={canNativeShare() ? "outline" : "default"}
                onClick={handleCopyText}
                className="flex-1 gap-2"
              >
                {copied === "text" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied === "text" ? t("shareCopied") : t("shareCopyText")}
              </Button>
            </div>
          </div>
        )}

        {/* Platform buttons */}
        <div
          className={`flex flex-wrap justify-center gap-2 border-t ${
            desktop ? "pt-2" : "pt-4"
          }`}
        >
          {PLATFORMS.map(({ id, Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => void handlePlatform(id)}
              title={label}
              aria-label={label}
              className={`flex items-center justify-center rounded-full bg-muted text-foreground transition-colors hover:bg-accent ${
                desktop ? "h-8 w-8" : "h-11 w-11"
              }`}
            >
              <Icon className="h-5 w-5" />
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
