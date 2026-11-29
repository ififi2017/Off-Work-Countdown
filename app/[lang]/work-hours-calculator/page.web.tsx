import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { siteConfig } from "@/config/site";
import { locales, type Locale } from "@/i18n-config";
import {
  WorkHoursCalculator,
  type WorkHoursCalculatorCopy,
} from "@/components/WorkHoursCalculator";
import { presetLocales, type PresetLocale } from "@/lib/content-locales";
import { presets } from "@/lib/presets";
import { getTranslations } from "@/lib/server/i18n";
import { localizedSocialMetadata } from "@/lib/server/metadata";
import { getPresetCopy } from "@/lib/server/presets";
import { webAppAlternates, webAppPageUrl } from "@/lib/site-urls";
import { WORK_HOURS_CALCULATOR_SLUG, calculateFinishTime } from "@/lib/work-hours";
import { getDirectoryPage, getRelatedPages } from "@/features/web-tools/catalog/pages";
import { AdSenseUnit } from "@/components/AdSenseUnit";

// 工时计算器：独立于倒计时的 Web 小工具（仅 Web 构建；`.web.tsx` 不进桌面导出）。
// 界面文案短，19 种语言都有；预设页也支持 19 种语言，可以互链。
// 计算器本体是客户端组件，但默认输入的结果、标题、说明都在首屏 HTML 里。

export const dynamicParams = false;

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

interface CalculatorPageCopy extends WorkHoursCalculatorCopy {
  metaTitle: string;
  metaDescription: string;
  heading: string;
  intro: string;
  backToApp: string;
  howHeading: string;
  howBody: string[];
  presetsHeading: string;
}

async function getCalculatorCopy(lang: string): Promise<CalculatorPageCopy> {
  return getTranslations(lang, "calculator");
}

function formatExampleClock(hhmm: string, lang: string): string {
  if (lang !== "en") return hhmm;
  const [hRaw, m] = hhmm.split(":");
  const h = Number(hRaw);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${m} ${period}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!locales.includes(lang as Locale)) return {};
  const copy = await getCalculatorCopy(lang);

  return {
    metadataBase: new URL(siteConfig.webAppUrl),
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: {
      canonical: webAppPageUrl(lang, WORK_HOURS_CALCULATOR_SLUG),
      languages: webAppAlternates(locales, WORK_HOURS_CALCULATOR_SLUG),
    },
    ...localizedSocialMetadata({
      lang,
      path: WORK_HOURS_CALCULATOR_SLUG,
      title: copy.metaTitle,
      description: copy.metaDescription,
    }),
  };
}

export default async function WorkHoursCalculatorPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!locales.includes(lang as Locale)) notFound();
  const copy = await getCalculatorCopy(lang);

  const hasPresets = presetLocales.includes(lang as PresetLocale);
  const presetCopy = hasPresets ? await getPresetCopy(lang) : null;
  const pageUrl = webAppPageUrl(lang, WORK_HOURS_CALCULATOR_SLUG);
  const toolsDirectory = getDirectoryPage(lang);
  const relatedSalaryTools = toolsDirectory ? getRelatedPages(toolsDirectory) : [];
  const finishExamples =
    lang === "en" || lang === "de"
      ? (["07:00", "08:00", "09:00", "10:00"] as const).map((start) => ({
          start: formatExampleClock(start, lang),
          with30: formatExampleClock(calculateFinishTime(start, 8 * 60, 30)?.end ?? "", lang),
          with60: formatExampleClock(calculateFinishTime(start, 8 * 60, 60)?.end ?? "", lang),
        }))
      : null;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: copy.heading,
        url: pageUrl,
        description: copy.metaDescription,
        inLanguage: lang,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "Any",
        browserRequirements: "Requires JavaScript",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        publisher: { "@id": `${siteConfig.officialSiteUrl}/#organization` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: siteConfig.brandName,
            item: webAppPageUrl(lang),
          },
          {
            "@type": "ListItem",
            position: 2,
            name: copy.heading,
            item: pageUrl,
          },
        ],
      },
    ],
  };

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-950">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <div className="mx-auto max-w-xl px-4 py-10 sm:px-5 sm:py-14">
        <Link
          href={`/${lang}`}
          className="inline-flex items-center gap-2 text-sm text-gray-600 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
        >
          <ArrowLeft size={16} className="rtl:rotate-180" aria-hidden="true" />
          {siteConfig.brandName} · {copy.backToApp}
        </Link>

        <h1 className="mt-8 text-3xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-4xl">
          {copy.heading}
        </h1>
        <p className="mt-3 text-base leading-7 text-gray-600 dark:text-gray-300">
          {copy.intro}
        </p>

        <div className="mt-8">
          <WorkHoursCalculator lang={lang} copy={copy} />
        </div>

        {toolsDirectory && (
          <p className="mt-6 text-sm">
            <Link href={toolsDirectory.path} className="text-orange-700 underline underline-offset-4 dark:text-orange-300">
              {toolsDirectory.title}
            </Link>
          </p>
        )}

        <AdSenseUnit placement="toolsInline" lazy className="mt-10" />

        <section className="mt-12">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
            {copy.howHeading}
          </h2>
          <div className="mt-3 space-y-3">
            {copy.howBody.map((paragraph, index) => (
              <p
                key={index}
                className="text-sm leading-6 text-gray-600 dark:text-gray-400"
              >
                {paragraph}
              </p>
            ))}
          </div>
        </section>

        {finishExamples && (
          <section className="mt-10 border-t border-gray-200 pt-6 dark:border-gray-800">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
              {lang === "de"
                ? "Beispiele für einen 8-Stunden-Arbeitstag"
                : "Common 8-hour shift finish times"}
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-gray-200 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
                    <th className="py-2 pe-4 font-medium">{copy.startLabel}</th>
                    <th className="py-2 pe-4 font-medium">
                      {lang === "de" ? "Mit 30 Min. Pause" : "With 30 min break"}
                    </th>
                    <th className="py-2 font-medium">
                      {lang === "de" ? "Mit 60 Min. Pause" : "With 60 min break"}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200/70 text-gray-700 dark:divide-gray-800/70 dark:text-gray-300">
                  {finishExamples.map((row) => (
                    <tr key={row.start}>
                      <td className="py-2 pe-4 font-medium text-gray-900 dark:text-gray-100">
                        {row.start}
                      </td>
                      <td className="py-2 pe-4">{row.with30}</td>
                      <td className="py-2">{row.with60}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {relatedSalaryTools.length > 0 && (
          <section className="mt-10 border-t border-gray-200 pt-6 dark:border-gray-800">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
              {lang === "zh-CN" ? "相关税前工资换算工具" : "Related gross pay calculators"}
            </h2>
            <ul className="mt-3 space-y-2 text-sm">
              {relatedSalaryTools.map((tool) => (
                <li key={tool.id}>
                  <Link
                    href={tool.path}
                    className="text-orange-700 underline-offset-4 transition-colors hover:underline dark:text-orange-300"
                  >
                    {tool.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {presetCopy && (
          <section className="mt-10 border-t border-gray-200 pt-6 dark:border-gray-800">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
              {copy.presetsHeading}
            </h2>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {presets.map((preset) => (
                <li key={preset.slug}>
                  <Link
                    href={`/${lang}/${preset.slug}`}
                    className="text-gray-600 underline-offset-4 transition-colors hover:text-gray-900 hover:underline dark:text-gray-400 dark:hover:text-white"
                  >
                    {presetCopy.items[preset.slug]?.name ?? preset.slug}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
