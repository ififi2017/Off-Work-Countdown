import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { locales, type Locale } from "@/i18n-config";
import { getTranslations } from "@/lib/server/i18n";
import { StoreRedirect } from "@/components/StoreRedirect";

// 分享落地页在电脑上显示的 QR code 指向这里：手机扫了以后，在浏览器里看
// 系统是 Android 还是 iOS，再转到 Google Play 或 App Store。判断只在浏览器
// 里做，不送出、不记录。仅 Web 构建（`.web.tsx` 不进桌面导出）。

export const dynamicParams = false;

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function GetAppPage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!locales.includes(lang as Locale)) notFound();
  const t = (await getTranslations(lang, "translation")) as Record<string, string>;
  return (
    <StoreRedirect
      copy={{
        opening: t.shareGetOpening,
        appStore: t.shareDownloadAppStore,
        playStore: t.shareDownloadPlayStore,
      }}
    />
  );
}
