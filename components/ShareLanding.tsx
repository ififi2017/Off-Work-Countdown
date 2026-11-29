"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { getTextDirection } from "@/i18n-config";
import { siteConfig } from "@/config/site";
import { decodeShift, encodeShift, type Shift, type ShareLanding as Landing } from "@/lib/share";
import { appStoreCampaignUrl, officialDownloadUrlFromWeb, type AppStoreShareCampaign } from "@/lib/site-urls";
import { startSecondTick } from "@/lib/second-tick";
import { track } from "@/lib/track";
import { TimeSelector } from "./TimeSelector";
import type { ShareReply } from "./ShareDialog";
import {
  compareShifts,
  compareTile,
  formatHm,
  formatHms,
  shareEndChoices,
  type CompareTile as Tile,
  type ShareComparison,
} from "./share-compare";

// 分享落地页（from=share / reply / share-plan）。只有这一屏用 4.0 的奶油底、
// 梅紫字和水位格；其余 Web 页面不变。只在 Web 构建里渲染。
// 选时间膠囊只用于比较，不写入访问者自己的设置；「只看我的倒数」才离开。
// 宽于 900 px 分两栏（左：对方的格子和「你呢？」；右：比较和下载）；
// 更窄时照手机版，内容最宽 560 px、居中。

const ShareDialog = dynamic(() => import("./ShareDialog").then((m) => m.ShareDialog), { ssr: false });

interface ShareLandingProps {
  landing: Landing;
  lang: string;
  /** Leaves the landing for the visitor's own countdown (handleUseOwnHours). */
  onUseOwnHours: () => void;
}

type Device = "ios" | "android" | "desktop";

// 只在浏览器里看 UA 决定下载区的样子，不送出、不记录。
function detectDevice(): Device {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod|mobile/i.test(ua)) return "ios";
  // iPadOS 默认报成 Mac；有多点触控的 "Mac" 当成 iPad。
  if (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return "ios";
  return "desktop";
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => startSecondTick(() => setNow(Date.now())), []);
  return now;
}

function duration(t: TFunction, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t("shareDurationMinutes", { m });
  if (m === 0) return t("shareDurationHours", { h });
  return t("shareDurationHoursMinutes", { h, m });
}

/** The line under a result, about the visitor's own remaining time. */
function subLine(t: TFunction, c: ShareComparison): string {
  if (c.mine.phase === "done") return t("shareSubDone");
  const time = formatHms(c.mine.remainingMs);
  if (c.outcome === "later") return t("shareSubLater", { time });
  if (c.outcome === "earlier") return t("shareSubEarlier", { time });
  return t("shareSubSame", { time });
}

/** What the replier sends back: written as "I" to "you". */
function buildReply(t: TFunction, c: ShareComparison, rtl: boolean): ShareReply {
  const d = duration(t, c.minutes);
  const time = c.mine.shift.end;
  const tile = (label: string, x: Tile) => ({
    label,
    time: formatHm(x.remainingMs),
    caption: t("shareCardOffAt", { time: x.shift.end }),
    progress: x.progress,
  });
  return {
    vs: c.theirs.shift,
    message:
      c.outcome === "later"
        ? t("shareReplyTextLater", { time, duration: d })
        : c.outcome === "earlier"
          ? t("shareReplyTextEarlier", { time, duration: d })
          : t("shareReplyTextSame", { time }),
    headline:
      c.outcome === "later"
        ? t("shareCardLater", { duration: d })
        : c.outcome === "earlier"
          ? t("shareCardEarlier", { duration: d })
          : t("shareCardSame"),
    tiles: [tile(t("shareYouLabel"), c.theirs), tile(t("shareCardMe"), c.mine)],
    footer: t("shareCardFooter"),
    rtl,
    moodId: c.outcome === "later" ? "tired" : c.outcome === "earlier" ? "celebrating" : "happy",
    title: t("shareReplyButton"),
  };
}

// 标题在中日韩文里只在空格和标点处断行，太长时才任意断开，再平衡各行长度。
const display = "font-black tracking-[-0.02em] [font-feature-settings:'tnum'] text-balance break-keep [overflow-wrap:anywhere]";
const ring =
  "focus:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--sl-water)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sl-bg)]";
const primaryButton = `flex h-14 w-full items-center justify-center rounded-full bg-[var(--sl-fg)] px-6 text-center text-base font-bold leading-tight text-[var(--sl-on-fg)] transition-opacity hover:opacity-90 ${ring}`;
const quietButton = `flex h-11 w-full items-center justify-center rounded-full px-4 text-center text-[0.95rem] font-semibold leading-tight text-[var(--sl-fg)] hover:underline ${ring}`;
// 右栏开头那一节不画分隔线。
const rightSection = `border-t-[1.5px] border-[var(--sl-line)] min-[900px]:first:mt-0 min-[900px]:first:border-t-0 min-[900px]:first:pt-0`;

function Water({ progress }: { progress: number }) {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-0 bottom-0 bg-[var(--sl-water)] motion-safe:transition-[height] motion-safe:duration-700"
      style={{ height: `${Math.max(0, Math.min(100, progress))}%` }}
    />
  );
}

function SmallTile({ label, tile, t }: { label: string; tile: Tile; t: TFunction }) {
  const percent = Math.floor(tile.progress);
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className={`relative h-[10.5rem] overflow-hidden rounded-[1.25rem] border-[2.5px] border-[var(--sl-fg)] min-[900px]:h-[11.25rem]`}>
        <Water progress={tile.progress} />
        <span className="absolute start-3 top-2.5 max-w-[calc(100%-1.5rem)] truncate text-sm font-bold">{label}</span>
        {/* 数字在水里：深色模式也维持梅紫，对比才够。 */}
        <span className={`absolute bottom-2.5 start-3 text-[1.75rem] leading-none text-[var(--sl-in-water)] ${display}`} dir="ltr">
          {formatHm(tile.remainingMs)}
        </span>
      </span>
      <span className="truncate text-[0.8125rem] font-semibold tabular-nums">
        {t("shareTileOffAtPercent", { time: tile.shift.end, percent })}
      </span>
    </span>
  );
}

function useStoreQr(campaign: AppStoreShareCampaign, enabled: boolean): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // /get 在浏览器里看手机系统，再转到 App Store 或 Google Play。
    const target = `${siteConfig.webAppUrl}/get?ct=${campaign}`;
    void import("qrcode")
      .then((QRCode) =>
        QRCode.toDataURL(target, { margin: 0, width: 240, color: { dark: "#2B1935", light: "#FFFFFF" } })
      )
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        // Without a code the desktop button and text links still work.
      });
    return () => {
      cancelled = true;
    };
  }, [campaign, enabled]);
  return src;
}

/** Desktop: scan a code for the phone app; the main button is the desktop app. */
function DesktopDownload({
  campaign,
  lang,
  body,
  desktopPrimary = true,
}: {
  campaign: AppStoreShareCampaign;
  lang: string;
  body: string;
  desktopPrimary?: boolean;
}) {
  const { t } = useTranslation();
  const qr = useStoreQr(campaign, true);
  const open = () => track("share_app_open");
  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <span className="flex h-[5.75rem] w-[5.75rem] shrink-0 items-center justify-center rounded-xl border-2 border-[var(--sl-fg)] bg-white p-1.5">
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt={t("shareDownloadScanTitle")} width={80} height={80} className="h-full w-full [image-rendering:pixelated]" />
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <strong className="text-[0.95rem] font-bold">{t("shareDownloadScanTitle")}</strong>
          <span className="text-[0.85rem] leading-5 text-[var(--sl-muted)]">{body}</span>
        </span>
      </div>
      {desktopPrimary ? (
        <a href={officialDownloadUrlFromWeb(lang)} target="_blank" rel="noopener noreferrer" onClick={open} className={primaryButton}>
          {t("shareDownloadDesktopButton")}
        </a>
      ) : (
        <a
          href={officialDownloadUrlFromWeb(lang)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={open}
          className={`self-center ${quietButton} w-auto underline-offset-4`}
        >
          {t("shareDownloadDesktopButton")}
        </a>
      )}
    </div>
  );
}

function PhoneDownload({
  campaign,
  lang,
  device,
  note,
}: {
  campaign: AppStoreShareCampaign;
  lang: string;
  device: Device;
  note?: string;
}) {
  const { t } = useTranslation();
  const open = () => track("share_app_open");
  const appStore = { href: appStoreCampaignUrl(campaign), primary: t("shareDownloadAppStore"), secondary: t("shareDownloadIphone") };
  const play = { href: siteConfig.googlePlay, primary: t("shareDownloadPlayStore"), secondary: t("shareDownloadAndroid") };
  const [first, second] = device === "android" ? [play, appStore] : [appStore, play];
  const link = "flex h-11 items-center px-1 underline-offset-4 hover:underline";
  return (
    <>
      <a href={first.href} target="_blank" rel="noopener noreferrer" onClick={open} className={`mt-4 ${primaryButton}`}>
        {first.primary}
      </a>
      {note && <span className="mt-1.5 text-center text-[0.8rem] text-[var(--sl-muted)]">{note}</span>}
      <span className="mt-1 flex flex-wrap justify-center gap-x-5 text-[0.85rem] font-semibold">
        <a href={second.href} target="_blank" rel="noopener noreferrer" onClick={open} className={link}>
          {second.secondary}
        </a>
        <a href={officialDownloadUrlFromWeb(lang)} target="_blank" rel="noopener noreferrer" onClick={open} className={link}>
          {t("shareDownloadDesktop")}
        </a>
      </span>
    </>
  );
}

function LockScreenPreview({ tile }: { tile: Tile | null }) {
  const clock = useMemo(() => {
    const d = new Date();
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  }, []);
  return (
    // 锁定画面示意：只是插图，读屏跳过。
    <div
      aria-hidden="true"
      className="relative h-[8.25rem] overflow-hidden rounded-[1.625rem] bg-[linear-gradient(160deg,#3A2342,#160D1C)] text-[#FFF1D8] dark:ring-1 dark:ring-[#FFF1D8]/15"
    >
      <span className="absolute inset-x-0 top-2 text-center text-[1.875rem] font-bold tabular-nums opacity-90" dir="ltr">
        {clock}
      </span>
      <div className="absolute inset-x-3 bottom-3 flex h-[3.875rem] flex-col justify-between rounded-[1.25rem] bg-[#FFF1D8]/[0.14] px-3.5 py-2.5">
        <span className="flex items-baseline justify-between" dir="ltr">
          <span className="flex items-center gap-1.5 text-xs font-bold">
            <svg viewBox="0 0 1024 1024" width="16" height="16">
              <path d="M415 793.8A298 298 0 1 1 804.5 568.9" fill="none" stroke="#F45A1E" strokeWidth="110" strokeLinecap="round" />
              <path d="M512 347V512l61 105.7" fill="none" stroke="#FFF1D8" strokeWidth="88" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="664.5" cy="776.1" r="86" fill="#F45A1E" />
            </svg>
            DoneAt
          </span>
          <span className="text-xl font-extrabold tabular-nums">{formatHms(tile?.remainingMs ?? 8287_000)}</span>
        </span>
        <span className="h-2 overflow-hidden rounded bg-[#FFF1D8]/20" dir="ltr">
          <span className="block h-full bg-[#F97316]" style={{ width: `${tile?.progress ?? 71}%` }} />
        </span>
      </div>
    </div>
  );
}

function DownloadSection({
  campaign,
  lang,
  tile,
  device,
}: {
  campaign: AppStoreShareCampaign;
  lang: string;
  tile: Tile | null;
  device: Device;
}) {
  const { t } = useTranslation();
  if (device === "desktop") {
    return (
      <section className={`mt-6 flex flex-col pt-5 ${rightSection}`}>
        <DesktopDownload campaign={campaign} lang={lang} body={t("shareDownloadScanBody")} />
      </section>
    );
  }
  const android = device === "android";
  return (
    <section className={`mt-6 flex flex-col pt-5 ${rightSection}`}>
      <h2 className={`mb-3 text-[1.375rem] leading-7 ${display}`}>
        {t(android ? "shareDownloadTitleAndroid" : "shareDownloadTitle")}
      </h2>
      <LockScreenPreview tile={tile} />
      <p className="mt-2.5 text-[0.85rem] leading-5">{t(android ? "shareDownloadBodyAndroid" : "shareDownloadBody")}</p>
      <PhoneDownload campaign={campaign} lang={lang} device={device} />
    </section>
  );
}

function Shell({ children, wide = true }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="share-landing min-h-[100svh] bg-[var(--sl-bg)] text-[var(--sl-fg)]">
      <main
        className={`mx-auto w-full max-w-[35rem] px-5 pb-16 pt-5 sm:pt-8 ${
          wide ? `min-[900px]:grid min-[900px]:max-w-[70rem] min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-14 min-[900px]:px-10 min-[900px]:pt-14` : "flex flex-col"
        }`}
      >
        {children}
      </main>
    </div>
  );
}

export function ShareLanding({ landing, lang, onUseOwnHours }: ShareLandingProps) {
  const { t } = useTranslation();
  const now = useNow();
  const rtl = getTextDirection(lang) === "rtl";
  // 只在客户端渲染（分享参数在挂载后才读），这里可以同步读 UA。
  const [device] = useState<Device>(detectDevice);
  const theirs = landing.source === "share-plan" ? null : landing.shift;
  const [myStart, setMyStart] = useState(theirs?.start ?? "09:00");
  const [myEnd, setMyEnd] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [dialogMounted, setDialogMounted] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const comparedRef = useRef(false);

  const theirTile = theirs ? compareTile(theirs, now) : null;
  const theirsDone = theirTile?.phase === "done";
  // 选项在页面打开时定下来，免得倒数过程中膠囊自己挪位。
  const [choices] = useState(() =>
    theirs ? shareEndChoices(theirs, theirs.start, Date.now(), compareTile(theirs, Date.now()).phase === "done") : []
  );

  const mine: Shift | null =
    landing.source === "reply"
      ? landing.vs
      : myEnd
        ? decodeShift(encodeShift({ start: myStart, end: myEnd }))
        : null;
  const comparison = theirs && mine ? compareShifts(mine, theirs, now) : null;

  const pick = (end: string) => {
    setMyEnd(end);
    if (!comparedRef.current) {
      comparedRef.current = true;
      track("share_compare");
    }
  };

  const openReply = () => {
    track("share_reply");
    setDialogMounted(true);
    setDialogOpen(true);
  };

  if (landing.source === "share-plan") {
    return (
      <Shell wide={false}>
        <span className="text-[0.85rem] text-[var(--sl-muted)]">{t("sharePlanFrom")}</span>
        <h1 className={`mt-1.5 text-[1.875rem] leading-[2.375rem] ${display}`}>{t("sharePlanTitle")}</h1>
        {/* 示意图，标明是范例：链接里没有日期，这里不假装有对方的方案。 */}
        <div aria-hidden="true" className="mt-4 grid grid-cols-9 gap-1">
          {[0, 0, 1, 1, 1, 1, 0, 0, 0].map((leave, i) => (
            <span
              key={i}
              className={`h-10 rounded-[7px] ${leave ? "bg-[var(--sl-fg)]" : "border-2 border-dashed border-[var(--sl-fg)]"}`}
            />
          ))}
        </div>
        <span className="mt-1.5 text-[0.8rem] text-[var(--sl-muted)]">{t("sharePlanExample")}</span>
        <p className="mt-3.5 text-[0.875rem] leading-[1.3rem]">{t("sharePlanBody")}</p>
        {device === "desktop" ? (
          // 请假规划在手机 App 里：电脑上以扫码为主，电脑版是次要链接。
          <DesktopDownload campaign="share-plan" lang={lang} body={t("sharePlanFree")} desktopPrimary={false} />
        ) : (
          <PhoneDownload campaign="share-plan" lang={lang} device={device} note={t("sharePlanFree")} />
        )}
        <button type="button" onClick={onUseOwnHours} className={`mt-2 ${quietButton}`}>
          {t("shareOnlyMine")}
        </button>
      </Shell>
    );
  }

  const theirTileLabel = t("shareTileShift", { who: t("shareTheyLabel"), start: theirs!.start, end: theirs!.end });
  const theirPercent = Math.floor(theirTile!.progress);

  const results = comparison && (
    <>
      <span className="mt-3.5 flex gap-3 min-[900px]:gap-3.5">
        {landing.source === "reply" ? (
          <>
            <SmallTile label={t("shareYouLabel")} tile={comparison.mine} t={t} />
            <SmallTile label={t("shareTheyLabel")} tile={comparison.theirs} t={t} />
          </>
        ) : (
          <>
            <SmallTile label={t("shareTheyLabel")} tile={comparison.theirs} t={t} />
            <SmallTile label={t("shareYouLabel")} tile={comparison.mine} t={t} />
          </>
        )}
      </span>
      <span className={`mt-4 flex flex-col min-[900px]:flex-row min-[900px]:gap-2.5`}>
        <button type="button" onClick={openReply} className={`${primaryButton} min-[900px]:h-[3.25rem] min-[900px]:flex-1`}>
          {landing.source === "reply" ? t("shareReplyAgain") : t("shareReplyButton")}
        </button>
        <button
          type="button"
          onClick={onUseOwnHours}
          className={`${quietButton} min-[900px]:h-[3.25rem] min-[900px]:flex-1 min-[900px]:border-2 min-[900px]:border-[var(--sl-fg)] min-[900px]:text-base min-[900px]:font-bold min-[900px]:hover:no-underline min-[900px]:hover:bg-[color-mix(in_srgb,var(--sl-fg)_10%,transparent)]`}
        >
          {t("shareOnlyMine")}
        </button>
      </span>
    </>
  );

  const dialog = dialogMounted && comparison && (
    <ShareDialog
      open={dialogOpen}
      onOpenChange={setDialogOpen}
      timeLeft={formatHms(comparison.mine.remainingMs)}
      progress={comparison.mine.progress}
      isOff={comparison.mine.phase === "done"}
      shift={comparison.mine.shift}
      reply={buildReply(t, comparison, rtl)}
    />
  );

  if (landing.source === "reply" && comparison) {
    // 从「你」的角度写：s 是回传的人（他），vs 是你。
    const head =
      comparison.outcome === "earlier"
        ? t("shareReplyResultLater", { duration: duration(t, comparison.minutes) })
        : comparison.outcome === "later"
          ? t("shareReplyResultEarlier", { duration: duration(t, comparison.minutes) })
          : t("shareResultSame");
    return (
      <Shell>
        <section aria-live="polite" className="flex flex-col">
          <span className="text-[0.85rem] text-[var(--sl-muted)]">{t("shareLandingReplyFrom")}</span>
          <h1 className={`mt-1.5 text-[1.625rem] leading-8 min-[900px]:text-[1.875rem] min-[900px]:leading-[2.375rem] ${display}`}>{head}</h1>
          <span className="mt-1 text-sm tabular-nums">{subLine(t, comparison)}</span>
          {results}
        </section>
        <div className="flex flex-col">
          <DownloadSection
            campaign="share-reply"
            lang={lang}
            tile={comparison.mine.phase === "running" ? comparison.mine : null}
            device={device}
          />
        </div>
        {dialog}
      </Shell>
    );
  }

  const head =
    comparison &&
    (comparison.outcome === "later"
      ? t("shareResultLater", { duration: duration(t, comparison.minutes) })
      : comparison.outcome === "earlier"
        ? t("shareResultEarlier", { duration: duration(t, comparison.minutes) })
        : t("shareResultSame"));

  return (
    <Shell>
      <section className="flex flex-col">
        <span className="text-[0.85rem] text-[var(--sl-muted)]">{t("shareLandingFrom")}</span>
        <div
          role="img"
          aria-label={`${theirTileLabel}. ${
            theirsDone
              ? t("shareTileTheyAreOff", { time: theirs!.end })
              : `${formatHms(theirTile!.remainingMs)} ${t("shareTileUntilOff", { percent: theirPercent })}`
          }`}
          className={`relative mt-2 h-[14.75rem] overflow-hidden rounded-[1.75rem] border-[2.5px] border-[var(--sl-fg)] min-[900px]:mt-2.5 min-[900px]:h-[18.75rem] min-[900px]:rounded-[1.875rem] ${
            theirsDone ? "bg-[var(--sl-water)] text-[var(--sl-in-water)]" : ""
          }`}
        >
          {!theirsDone && <Water progress={theirTile!.progress} />}
          <span className={`absolute start-4 top-3.5 max-w-[calc(100%-2rem)] truncate text-sm font-bold min-[900px]:start-5 min-[900px]:top-4 min-[900px]:text-[0.95rem]`} dir="auto">
            {theirTileLabel}
          </span>
          <span
            className={`absolute bottom-11 start-4 text-[4rem] leading-[4.125rem] text-[var(--sl-in-water)] min-[900px]:bottom-12 min-[900px]:start-5 min-[900px]:text-[5.25rem] min-[900px]:leading-[5.375rem] ${display}`}
            dir={theirsDone ? undefined : "ltr"}
          >
            {theirsDone ? t("shareTileFull") : formatHms(theirTile!.remainingMs)}
          </span>
          <span className={`absolute bottom-4 start-4 max-w-[calc(100%-2rem)] truncate text-sm font-semibold text-[var(--sl-in-water)] min-[900px]:bottom-[1.125rem] min-[900px]:start-5 min-[900px]:text-[0.95rem]`}>
            {theirsDone
              ? t("shareTileTheyAreOff", { time: theirs!.end })
              : theirTile!.phase === "before"
                ? t("shareTileBefore", { time: theirs!.start })
                : t("shareTileUntilOff", { percent: theirPercent })}
          </span>
        </div>

        <h2 className={`mt-6 text-2xl leading-[1.875rem] min-[900px]:text-[1.625rem] ${display}`}>
          {theirsDone ? t("shareAskRemaining") : t("shareAskEnd")}
        </h2>
        <div role="group" aria-label={t("shareChipsLabel")} className="mt-2.5 grid grid-cols-5 gap-1.5">
          {choices.map((end) => {
            const selected = myEnd === end;
            return (
              <button
                key={end}
                type="button"
                aria-pressed={selected}
                onClick={() => pick(end)}
                className={`h-11 rounded-full border-2 border-[var(--sl-fg)] text-sm font-bold tabular-nums transition-colors ${ring} ${
                  selected ? "bg-[var(--sl-fg)] text-[var(--sl-on-fg)]" : "hover:bg-[color-mix(in_srgb,var(--sl-fg)_10%,transparent)]"
                }`}
                dir="ltr"
              >
                {end}
              </button>
            );
          })}
        </div>
        <span className="mt-2 text-[0.8125rem] text-[var(--sl-muted)]">
          {t("shareStartLine", { time: myStart })} ·{" "}
          <button
            type="button"
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
            className="rounded font-semibold text-[var(--sl-fg)] underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sl-water)]"
          >
            {t("shareChangeTime")}
          </button>
        </span>
        {editing && (
          // 现有的时间输入。只用于这次比较，不写入访问者的设置。
          <div className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-white/80 p-3 text-gray-900 dark:bg-white/[0.06] dark:text-gray-100">
            <TimeSelector id="shareMyStart" label={t("startTime")} value={myStart} onChange={(h, m) => setMyStart(`${h}:${m}`)} />
            <TimeSelector
              id="shareMyEnd"
              label={t("endTime")}
              value={myEnd ?? theirs!.end}
              onChange={(h, m) => pick(`${h}:${m}`)}
            />
          </div>
        )}
      </section>

      <div className="flex flex-col">
        {comparison && (
          <section aria-live="polite" className={`mt-5 flex flex-col pt-[1.125rem] ${rightSection}`}>
            <h2 className={`text-[1.625rem] leading-8 min-[900px]:text-[1.875rem] min-[900px]:leading-[2.375rem] ${display}`}>{head}</h2>
            <span className="mt-1 text-sm tabular-nums">{subLine(t, comparison)}</span>
            {results}
          </section>
        )}
        <DownloadSection campaign="share-landing" lang={lang} tile={theirsDone ? null : theirTile} device={device} />
      </div>
      {dialog}
    </Shell>
  );
}
