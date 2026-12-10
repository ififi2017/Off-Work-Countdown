"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { encodeShift } from "@/lib/share";

// The plan opens this entry a week after DoneAt 4.0 for the web launches.
// Until then it ships switched off; turning it on is this one line.
export const WEB_FOUR_ENTRY_OPEN = false;

const DISMISSED_KEY = "webFourEntryDismissed";

interface WebFourEntryProps {
  lang: string;
  startTime: string;
  endTime: string;
}

/**
 * One line under the setup card that takes this shift to DoneAt 4.0 for the
 * web (web.doneat.app). The link carries only the start and end times, as a
 * share link does; pay never leaves this browser. Closing it is remembered
 * here. The caller shows it only on the web page in setup: never during a
 * countdown, in the installed app, on Desktop or in the extension.
 */
export function WebFourEntry({ lang, startTime, endTime }: WebFourEntryProps) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!WEB_FOUR_ENTRY_OPEN) return;
    try {
      setVisible(window.localStorage.getItem(DISMISSED_KEY) !== "1");
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible || startTime === endTime) return null;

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
    <div className="mt-4 flex items-start gap-2 px-2 text-[0.8125rem] leading-5 text-gray-600 dark:text-gray-400">
      <p className="min-w-0 flex-1">
        {t("webFourEntryLine")}{" "}
        <a
          href={href}
          className="font-medium text-gray-900 underline decoration-gray-300 underline-offset-2 hover:decoration-gray-900 dark:text-gray-100 dark:decoration-gray-600 dark:hover:decoration-gray-100"
        >
          {t("webFourEntryAction")}
        </a>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t("close")}
        title={t("close")}
        className="-me-1 -mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-black/[0.05] hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:hover:bg-white/[0.08] dark:hover:text-gray-200"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
