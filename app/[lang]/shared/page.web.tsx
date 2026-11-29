import type { Metadata } from "next";
import Home from "../page";
import { sharePreviewMetadata, type ShareQuery } from "@/lib/server/share-metadata";

// 根路径分享链接（/{lang}?s=…&from=share|reply）由 middleware 改写到这里：画面与
// 首页完全相同，只是链接预览按 s 写标题并换上对应的预览图。仅 Web 构建。

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<ShareQuery>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  return sharePreviewMetadata(lang, query);
}

export default function SharedPage({ params }: Props) {
  return <Home params={params} />;
}
