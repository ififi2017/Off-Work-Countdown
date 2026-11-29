"use client";

import { useEffect, useState } from "react";
import { siteConfig } from "@/config/site";
import { appStoreCampaignUrl, type AppStoreShareCampaign } from "@/lib/site-urls";

const CAMPAIGNS: readonly AppStoreShareCampaign[] = ["share-landing", "share-reply", "share-plan"];

function campaignFrom(search: string): AppStoreShareCampaign {
  const ct = new URLSearchParams(search).get("ct");
  return CAMPAIGNS.find((c) => c === ct) ?? "share-landing";
}

/** Sends a phone that scanned the share landing's code to its own store. */
export function StoreRedirect({ copy }: { copy: { opening: string; appStore: string; playStore: string } }) {
  const [links, setLinks] = useState<{ apple: string; play: string } | null>(null);

  useEffect(() => {
    const apple = appStoreCampaignUrl(campaignFrom(window.location.search));
    const play = siteConfig.googlePlay;
    setLinks({ apple, play });
    window.location.replace(/android/i.test(navigator.userAgent) ? play : apple);
  }, []);

  const button =
    "flex h-12 w-full items-center justify-center rounded-full border-2 border-[var(--sl-fg)] px-5 text-sm font-bold";
  return (
    <div className="share-landing flex min-h-[100svh] items-center justify-center bg-[var(--sl-bg)] px-5 text-[var(--sl-fg)]">
      <main className="flex w-full max-w-xs flex-col items-center gap-3 text-center">
        <p className="text-base font-semibold">{copy.opening}</p>
        {links && (
          <>
            <a href={links.apple} className={button}>
              {copy.appStore}
            </a>
            <a href={links.play} className={button}>
              {copy.playStore}
            </a>
          </>
        )}
      </main>
    </div>
  );
}
