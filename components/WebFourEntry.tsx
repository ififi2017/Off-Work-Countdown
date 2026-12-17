"use client";

import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { encodeShift } from "@/lib/share";

// Open since DoneAt 4.0 for the web had held for a week after its launch.
// Set to false to close the entry again; nothing else needs to change.
export const WEB_FOUR_ENTRY_OPEN = true;

const DISMISSED_KEY = "webFourEntryDismissed";

interface WebFourEntryProps {
  lang: string;
  startTime: string;
  endTime: string;
  /** What takes this line's place once it is closed: one invitation at a time. */
  otherwise?: ReactNode;
}

/**
 * One line under the setup card that takes this shift to DoneAt 4.0 for the
 * web (web.doneat.app). The link carries only the start and end times, as a
 * share link does; pay never leaves this browser. Closing it is remembered
 * here. The caller shows it only on the web page in setup: never during a
 * countdown, in the installed app, on Desktop or in the extension.
 */
export function WebFourEntry({ lang, startTime, endTime, otherwise = null }: WebFourEntryProps) {
  const { t } = useTranslation();
  // null until this browser's choice is read, so neither line flashes first.
  const [visible, setVisible] = useState<boolean | null>(null);

  useEffect(() => {
    if (!WEB_FOUR_ENTRY_OPEN) {
      setVisible(false);
      return;
    }
    try {
      setVisible(window.localStorage.getItem(DISMISSED_KEY) !== "1");
    } catch {
      setVisible(true);
    }
  }, []);

  if (visible === null) return null;
  if (!visible || startTime === endTime) return otherwise;

  const href = `https://web.doneat.app/${lang}/?s=${encodeShift({ start: startTime, end: endTime })}&from=classic`;
  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Nothing to remember it in; it stays hidden for this visit.
    }
  };

  return (
    <aside
      data-web-four-entry
      className="mt-2 flex items-center justify-center gap-1 px-1 text-[0.8125rem] leading-5 text-gray-600 dark:text-gray-400"
    >
      <p className="flex min-w-0 flex-wrap items-center justify-center gap-x-2 text-center">
        <span>{t("webFourEntryLine")}</span>
        <a
          href={href}
          className="inline-flex min-h-8 items-center rounded-sm font-medium text-gray-900 underline decoration-gray-400 underline-offset-2 transition-colors hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-gray-100 dark:decoration-gray-500"
        >
          {t("webFourEntryAction")}
        </a>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t("close")}
        title={t("close")}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-black/5 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 active:bg-black/10 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </aside>
  );
}
