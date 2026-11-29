import type { Metadata } from "next";
import Home from "../page";
import { APP_CLIP_BANNER } from "@/lib/app-site-association";
import { sharePreviewMetadata, type ShareQuery } from "@/lib/server/share-metadata";

// App Clip 实验：/share?s=… 由 middleware 转到 /{lang}/share，画面走同一个分享
// 落地流程（由客户端读 s / vs / from）。只有这一页的 Smart App Banner 是 App Clip
// 卡片，其他页面仍是 layout 里一般的下载横幅。用 .web.tsx：桌面导出没有它。

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<ShareQuery>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  return {
    ...(await sharePreviewMetadata(lang, query)),
    itunes: null,
    other: { "apple-itunes-app": APP_CLIP_BANNER },
  };
}

export default function SharePage({ params }: Props) {
  return <Home params={params} />;
}
