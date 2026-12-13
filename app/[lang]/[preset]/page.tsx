import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "@/config/site";
import { ContentPage } from "@/components/ContentPage";
import { getPresetCopy } from "@/lib/server/presets";
import { presets, getPreset } from "@/lib/presets";
import { getShiftLengthHours } from "@/lib/countdown";
import { IS_WEB_BUILD } from "@/lib/build-target";
import {
  WORK_HOURS_CALCULATOR_SLUG,
  calculateHoursWorked,
} from "@/lib/work-hours";
import { encodeShift } from "@/lib/share";
import { localizedSocialMetadata } from "@/lib/server/metadata";
import { presetLocales } from "@/lib/content-locales";
import {
  isContentSlug,
  officialDownloadUrlFromWeb,
  officialPageUrl,
  webAppAlternates,
  webAppPageUrl,
} from "@/lib/site-urls";

// 五页长文已迁到官网，本仓不再保留同名页面。Web 上旧 URL 由 next.config 301；
// 若落到这一段（例如桌面静态导出），直接 404，不要当成预设班次。
export const dynamicParams = false;

export function generateStaticParams() {
  return presetLocales.flatMap((lang) =>
    presets.map((p) => ({ lang, preset: p.slug }))
  );
}

function alternatesFor(slug: string) {
  return webAppAlternates(presetLocales, slug);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; preset: string }>;
}): Promise<Metadata> {
  const { lang, preset } = await params;
  if (isContentSlug(preset)) return {};
  const copy = await getPresetCopy(lang);
  const item = copy.items[preset];
  if (!item) return {};

  return {
    metadataBase: new URL(siteConfig.webAppUrl),
    title: item.metaTitle,
    description: item.metaDescription,
    alternates: {
      canonical: webAppPageUrl(lang, preset),
      languages: alternatesFor(preset),
    },
    ...localizedSocialMetadata({
      lang,
      path: preset,
      title: item.metaTitle,
      description: item.metaDescription,
      type: "article",
    }),
  };
}

// 小时数去掉多余的 .0，9.5 这类保留一位小数。
function formatHours(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
}

export default async function PresetPage({
  params,
}: {
  params: Promise<{ lang: string; preset: string }>;
}) {
  const { lang, preset } = await params;
  if (isContentSlug(preset)) notFound();
  const definition = getPreset(preset);
  const copy = await getPresetCopy(lang);
  const item = copy.items[preset];
  if (!definition || !item) notFound();

  const perDay = getShiftLengthHours(
    definition.shift.start,
    definition.shift.end
  );
  const perWeek = perDay * definition.daysPerWeek;

  const facts = [
    {
      label: copy.scheduleLabel,
      value: `${definition.shift.start} – ${definition.shift.end}`,
    },
    {
      label: copy.perDayLabel,
      value: `${formatHours(perDay)}${copy.hoursUnit}`,
    },
    {
      label: copy.perWeekLabel,
      value: `${formatHours(perWeek)}${copy.hoursUnit}`,
    },
  ];

  // 午休不计薪时的实际工时：「9 to 5 是几个小时」这类搜索要的就是这张表。
  // 跨度与扣除都走 lib/work-hours（底层是 getShiftLengthHours），不另写公式。
  const breakRows = [0, 30, 60].flatMap((minutes) => {
    const worked = calculateHoursWorked(
      definition.shift.start,
      definition.shift.end,
      minutes
    );
    if (!worked) return [];
    const paid = worked.paidMinutes / 60;
    return [
      {
        label:
          minutes === 0
            ? copy.breakNone
            : copy.breakMinutes.replace("{{minutes}}", String(minutes)),
        perDay: `${formatHours(paid)}${copy.hoursUnit}`,
        perWeek: `${formatHours(paid * definition.daysPerWeek)}${copy.hoursUnit}`,
      },
    ];
  });

  // 带上班次直接开始倒计时。不加 from=share —— 那是访问者自己选的作息，
  // 不该显示「有人分享给你」，也理应写入本地设置。
  const startHref = `/${lang}?s=${encodeShift(definition.shift)}`;
  const downloadHref = IS_WEB_BUILD
    ? officialDownloadUrlFromWeb(lang)
    : officialPageUrl(lang, "download");

  return (
    <ContentPage
      lang={lang}
      slug={preset}
      backLabel={copy.backToApp}
      heading={item.name}
      intro={item.intro}
      availableLocales={presetLocales}
    >
      <p className="mb-8 text-base leading-7 text-gray-600 dark:text-gray-300">
        {copy.webBoundary}
      </p>

      <dl className="grid grid-cols-3 gap-3">
        {facts.map((f) => (
          <div
            key={f.label}
            className="rounded-xl bg-white/70 px-3 py-3 text-center dark:bg-black/20"
          >
            <dt className="text-xs text-gray-500 dark:text-gray-400">
              {f.label}
            </dt>
            <dd className="mt-1 text-sm font-semibold text-gray-900 dark:text-white">
              {f.value}
            </dd>
          </div>
        ))}
      </dl>

      <section className="mt-8">
        <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
          {copy.breakTableHeading}
        </h2>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-start text-xs text-gray-500 dark:text-gray-400">
              <th scope="col" className="pb-2 text-start font-medium">
                {copy.breakTableBreak}
              </th>
              <th scope="col" className="pb-2 text-end font-medium">
                {copy.perDayLabel}
              </th>
              <th scope="col" className="pb-2 text-end font-medium">
                {copy.perWeekLabel}
              </th>
            </tr>
          </thead>
          <tbody>
            {breakRows.map((row) => (
              <tr
                key={row.label}
                className="border-t border-gray-200 dark:border-gray-700"
              >
                <th
                  scope="row"
                  className="py-2 text-start font-normal text-gray-600 dark:text-gray-300"
                >
                  {row.label}
                </th>
                <td className="py-2 text-end font-semibold tabular-nums text-gray-900 dark:text-white">
                  {row.perDay}
                </td>
                <td className="py-2 text-end tabular-nums text-gray-600 dark:text-gray-300">
                  {row.perWeek}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {IS_WEB_BUILD && (
          <Link
            href={`/${lang}/${WORK_HOURS_CALCULATOR_SLUG}`}
            className="mt-3 inline-block text-sm text-gray-600 underline underline-offset-4 transition-colors hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
          >
            {copy.calculatorLink}
          </Link>
        )}
      </section>

      <div className="mt-8 space-y-4">
        {item.body.map((para, i) => (
          <p
            key={i}
            className="text-base leading-7 text-gray-600 dark:text-gray-300"
          >
            {para}
          </p>
        ))}
      </div>

      <div className="mt-8 flex flex-col items-start gap-3">
        <Link
          href={startHref}
          className="inline-flex rounded-xl bg-gray-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
        >
          {copy.startCta}
        </Link>
        <a
          href={downloadHref}
          className="text-sm text-gray-600 underline-offset-4 transition-colors hover:text-gray-900 hover:underline dark:text-gray-400 dark:hover:text-white"
        >
          {copy.iosCta}
        </a>
      </div>

      {/* 预设页之间互链，爬虫才走得到。 */}
      <section className="mt-12 border-t border-gray-200 pt-6 dark:border-gray-700">
        <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-200">
          {copy.otherPresetsHeading}
        </h2>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {presets
            .filter((p) => p.slug !== preset)
            .map((p) => (
              <li key={p.slug}>
                <Link
                  href={`/${lang}/${p.slug}`}
                  className="text-gray-600 underline-offset-4 transition-colors hover:text-gray-900 hover:underline dark:text-gray-400 dark:hover:text-white"
                >
                  {copy.items[p.slug]?.name ?? p.slug}
                </Link>
              </li>
            ))}
        </ul>
      </section>
    </ContentPage>
  );
}
