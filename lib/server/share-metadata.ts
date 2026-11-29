import type { Metadata } from "next";
import { siteConfig } from "@/config/site";
import { decodeShift, encodeShift } from "@/lib/share";
import { getTranslations } from "@/lib/server/i18n";
import { webAppPageUrl } from "@/lib/site-urls";

export type ShareQuery = Record<string, string | string[] | undefined>;

/**
 * Link-preview metadata for a shared countdown: "I'm off at 18:00. You?" and
 * the /og/share card for that time. Previews are cached, so no countdown.
 * An invalid or missing `s` returns {} and keeps the home page's defaults.
 */
export async function sharePreviewMetadata(lang: string, query: ShareQuery): Promise<Metadata> {
  const shift = decodeShift(typeof query.s === "string" ? query.s : null);
  if (!shift) return {};
  const seo = (await getTranslations(lang, "seo")) as Record<string, string>;
  const title = seo.shareOgTitle.replace("{{time}}", shift.end);
  const description = seo.shareOgDescription;
  const image = `${siteConfig.webAppUrl}/og/share?s=${encodeShift(shift)}`;
  return {
    openGraph: {
      title,
      description,
      type: "website",
      locale: lang,
      url: webAppPageUrl(lang),
      siteName: seo.siteName,
      images: [{ url: image, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}
