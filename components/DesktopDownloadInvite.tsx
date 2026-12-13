"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Monitor, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isInstalledApp } from "@/lib/installed-app";
import { parseShareLanding } from "@/lib/share";
import { officialDownloadUrlFromWeb } from "@/lib/site-urls";
import { track } from "@/lib/track";

const DISMISS_KEY = "desktop-download-invite-v1-dismissed";

/** Whether this visitor will see the invite (Mac/Windows, not yet dismissed). */
export function desktopInviteWillShow(): boolean {
  if (isInstalledApp() || parseShareLanding(window.location.search)) return false;
  try {
    if (localStorage.getItem(DISMISS_KEY)) return false;
  } catch {
    return false;
  }
  const userAgent = navigator.userAgent.toLowerCase();
  const isTouchMac = /macintosh/.test(userAgent) && navigator.maxTouchPoints > 1;
  return /windows nt|macintosh/.test(userAgent) && !isTouchMac;
}

export function DesktopDownloadInvite() {
  const { t, i18n } = useTranslation();
  const [visible, setVisible] = useState(false);
  const invite = useRef<HTMLElement>(null);

  useEffect(() => {
    setVisible(desktopInviteWillShow());
  }, []);

  useEffect(() => {
    // A tall or expanded timer can put the inline link below the fold.
    if (!visible || !invite.current) return;
    if (typeof IntersectionObserver === "undefined") {
      track("desktop_invite_view");
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      track("desktop_invite_view");
    });
    observer.observe(invite.current);
    return () => observer.disconnect();
  }, [visible]);

  const close = (event: "desktop_invite_dismiss" | "desktop_invite_open") => {
    try {
      localStorage.setItem(DISMISS_KEY, "true");
    } catch {
      // The invite can still be closed for this visit.
    }
    setVisible(false);
    track(event);
  };

  if (!visible) return null;

  return (
    <aside
      ref={invite}
      data-desktop-invite
      className="mt-2 flex items-center justify-center gap-1 px-1 text-[0.8125rem] leading-5 text-gray-600 dark:text-gray-400"
    >
      <p className="flex min-w-0 flex-wrap items-center justify-center gap-x-2 text-center">
        <span className="inline-flex items-center gap-1.5">
          <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("desktopInviteTitle")}
        </span>
        <a
          href={officialDownloadUrlFromWeb(i18n.language)}
          target="_blank"
          rel="noopener noreferrer"
          title={t("downloadDesktopApp")}
          onClick={() => close("desktop_invite_open")}
          className="inline-flex min-h-8 items-center gap-0.5 rounded-sm font-medium text-gray-900 underline decoration-gray-400 underline-offset-2 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-gray-100 dark:decoration-gray-500"
        >
          {t("desktopInviteButton")}
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
        </a>
      </p>
      <button
        type="button"
        onClick={() => close("desktop_invite_dismiss")}
        aria-label={t("notNow")}
        title={t("notNow")}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-black/5 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 active:bg-black/10 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </aside>
  );
}
