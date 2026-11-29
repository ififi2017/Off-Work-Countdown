import type { Metadata } from "next";
import Home from "../page";
import { siteConfig } from "@/config/site";
import { decodeShift, encodeShift } from "@/lib/share";
import { getTranslations } from "@/lib/server/i18n";
import { webAppPageUrl } from "@/lib/site-urls";
import { APP_CLIP_BANNER } from "@/lib/app-site-association";

// 分享链接（/{lang}?s=…&from=share|reply）由 middleware 改写到这里：画面与首页
// 完全相同，只是链接预览按 s 写「我 18:00 下班，你呢？」并换上对应的预览图。
// 预览会被聊天软件缓存，所以只写下班时间，不放倒数。仅 Web 构建。

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  const shift = decodeShift(typeof query.s === "string" ? query.s : null);
  // 不合法的班次：沿用首页的标题、默认预览图和一般的下载横幅。
  if (!shift) return {};
  const from = typeof query.from === "string" ? query.from : null;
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
    // 分享落地（from=share / reply）的 Smart App Banner 改成 App Clip 卡片；
    // 其他页面仍是 layout 里一般的下载横幅。
    ...(from === "share" || from === "reply"
      ? { itunes: null, other: { "apple-itunes-app": APP_CLIP_BANNER } }
      : {}),
  };
}

export default function SharedPage({ params }: Props) {
  return <Home params={params} />;
}
