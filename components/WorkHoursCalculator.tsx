"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Timer } from "lucide-react";
import { TimeSelector } from "@/components/TimeSelector";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { encodeShift } from "@/lib/share";
import { officialHomeUrl } from "@/lib/site-urls";
import { track } from "@/lib/track";
import {
  MINUTES_PER_DAY,
  calculateFinishTime,
  calculateHoursWorked,
  calculateWeekHours,
  parseClockTime,
  splitMinutes,
  type WorkDay,
} from "@/lib/work-hours";

export interface WorkHoursCalculatorCopy {
  modeFinish: string;
  modeHours: string;
  startLabel: string;
  endLabel: string;
  workLabel: string;
  hoursUnit: string;
  minutesUnit: string;
  breakLabel: string;
  breakNone: string;
  breakMinutes: string;
  daysLabel: string;
  varyDays: string;
  dayOff: string;
  weekTotal: string;
  daysWorked: string;
  dayAverage: string;
  finishResult: string;
  nextDay: string;
  timeAtWork: string;
  hoursResult: string;
  clockTime: string;
  breakTaken: string;
  perWeek: string;
  toGo: string;
  invalidBreak: string;
  invalidSpan: string;
  startCountdown: string;
  durationHM: string;
  durationH: string;
  durationM: string;
  adEyebrow: string;
  adTitle: string;
  adBody: string;
  adCta: string;
  exampleHeading: string;
  exampleHint: string;
}

type Mode = "finish" | "hours";

const BREAK_OPTIONS = [0, 15, 30, 45, 60, 90] as const;
const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;
/** 1970-01-05 是星期一；只用来取本地化的星期名。 */
const MONDAY_UTC = Date.UTC(1970, 0, 5);
const EXAMPLE_HOURS = 8;
const EXAMPLE_STARTS = ["07:00", "08:00", "09:00", "10:00"];
const EXAMPLE_BREAKS = [0, 30, 60];
const INITIAL_STARTS: Record<string, string> = { en: "07:00", de: "08:00", id: "08:00" };
const PLATFORMS = "iPhone · iPad · Android · Mac · Windows";

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
    String(values[key] ?? "")
  );
}

function clampInt(raw: string, max: number): number {
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(value, max);
}

/** 起止（当天第几分钟）→ 24 小时轴上的一段或两段（跨零点时折成两段）。 */
function timelineSegments(start: number, span: number): Array<[number, number]> {
  const end = start + span;
  if (end <= MINUTES_PER_DAY) return [[start, end]];
  return [
    [start, MINUTES_PER_DAY],
    [0, end - MINUTES_PER_DAY],
  ];
}

export function WorkHoursCalculator({
  lang,
  copy,
}: {
  lang: string;
  copy: WorkHoursCalculatorCopy;
}) {
  const id = useId();
  const resultRef = useRef<HTMLDivElement>(null);
  // The initial HTML, visible example and editable values describe the same shift.
  const showExamples = lang === "en" || lang === "de";
  const [mode, setMode] = useState<Mode>(lang === "it" || lang === "id" ? "hours" : "finish");
  const [baseStart, setBaseStart] = useState(INITIAL_STARTS[lang] ?? "09:00");
  const [workHours, setWorkHours] = useState(EXAMPLE_HOURS);
  const [workMinutes, setWorkMinutes] = useState(0);
  const [baseBreak, setBaseBreak] = useState(showExamples ? 30 : 60);
  const [baseEnd, setBaseEnd] = useState(() =>
    calculateFinishTime(baseStart, EXAMPLE_HOURS * 60, baseBreak)!.end
  );
  const [days, setDays] = useState(5);
  // 每天时刻不同：周一到周日七条，上面的时刻和休息编辑选中的那一天。
  const [week, setWeek] = useState<WorkDay[] | null>(null);
  const [selectedDay, setSelectedDay] = useState(0);
  const activeWeek = mode === "hours" ? week : null;
  const { start, end, breakMinutes } = activeWeek
    ? activeWeek[selectedDay]
    : { start: baseStart, end: baseEnd, breakMinutes: baseBreak };

  // 换一天就换一组输入框，前一天没提交完的草稿不会写进新选的这天。
  const editorKey = activeWeek ? selectedDay : "base";

  function updateDay(index: number, patch: Partial<WorkDay>) {
    setWeek((current) =>
      current && current.map((day, i) => (i === index ? { ...day, ...patch } : day))
    );
  }
  // 改一个休息日的时刻，就是要把这天算进来。
  const setStart = (value: string) =>
    activeWeek ? updateDay(selectedDay, { start: value, worked: true }) : setBaseStart(value);
  const setEnd = (value: string) =>
    activeWeek ? updateDay(selectedDay, { end: value, worked: true }) : setBaseEnd(value);
  const setBreakMinutes = (value: number) =>
    activeWeek ? updateDay(selectedDay, { breakMinutes: value, worked: true }) : setBaseBreak(value);

  function toggleWeek(next: boolean) {
    if (next) {
      // 从当前这段班铺满一周，只需要改不一样的那几天。
      setWeek(
        Array.from({ length: 7 }, (_, index) => ({
          worked: index < days, start, end, breakMinutes,
        }))
      );
      setSelectedDay(0);
      return;
    }
    setBaseStart(start);
    setBaseEnd(end);
    setBaseBreak(breakMinutes);
    setDays(Math.max(1, week?.filter((day) => day.worked).length ?? days));
    setWeek(null);
  }

  // 英文例表和结果从首屏就用 AM/PM。依赖浏览器 Intl 的语言在挂载后才切换，
  // 避免服务端与浏览器 ICU 数据不同导致的水合不一致。「今天还剩多久」同理。
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const timeFormatter = useMemo(() => {
    if (!now) return null;
    try {
      return new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" });
    } catch {
      return null;
    }
    // 只在首次挂载时建一次；now 每 30 秒更新，不必重建。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, now === null]);

  const formatTime = (value: string): string => {
    if (lang === "en") {
      const [hours, minutes] = value.split(":");
      const hour = Number(hours);
      return `${hour % 12 || 12}:${minutes} ${hour >= 12 ? "PM" : "AM"}`;
    }
    if (lang === "de" || !timeFormatter) return value;
    const [h, m] = value.split(":").map(Number);
    return timeFormatter.format(new Date(2000, 0, 1, h, m));
  };

  const formatDuration = (total: number): string => {
    const { hours, minutes } = splitMinutes(total);
    if (hours > 0 && minutes > 0) return fill(copy.durationHM, { hours, minutes });
    if (hours > 0) return fill(copy.durationH, { hours });
    return fill(copy.durationM, { minutes });
  };

  const finish = calculateFinishTime(start, workHours * 60 + workMinutes, breakMinutes);
  const worked = calculateHoursWorked(start, end, breakMinutes);
  const weekHours = activeWeek && calculateWeekHours(activeWeek);
  // 只在用户打开「每天不同」之后才渲染，不会影响水合。
  const dayName = (index: number, weekday: "short" | "long") =>
    new Intl.DateTimeFormat(lang, { weekday, timeZone: "UTC" }).format(
      new Date(MONDAY_UTC + index * 86_400_000)
    );

  function changeMode(next: Mode) {
    if (mode === next) return;
    // Keep the current example or edited shift when switching the question.
    if (next === "hours" && finish) setBaseEnd(finish.end);
    if (next === "finish" && worked && worked.spanMinutes < MINUTES_PER_DAY) {
      const { hours, minutes } = splitMinutes(worked.paidMinutes);
      setWorkHours(hours);
      setWorkMinutes(minutes);
    }
    if (next === "finish") {
      setBaseStart(start);
      setBaseBreak(breakMinutes);
    }
    setMode(next);
  }

  function applyExample(exampleStart: string, pause: number) {
    setMode("finish");
    setBaseStart(exampleStart);
    setWorkHours(EXAMPLE_HOURS);
    setWorkMinutes(0);
    setBaseBreak(pause);
    track("calculator_example_apply");
    // Wait for the days field to disappear if we were in hours mode.
    requestAnimationFrame(() => {
      resultRef.current?.focus({ preventScroll: true });
      resultRef.current?.scrollIntoView({ block: "center" });
    });
  }

  const startMinutes = parseClockTime(start);
  const shiftEnd = mode === "finish" ? finish?.end : worked ? end : undefined;
  const span = mode === "finish" ? finish?.spanMinutes : worked?.spanMinutes;
  const error =
    mode === "finish"
      ? finish
        ? null
        : startMinutes === null
          ? null
          : copy.invalidSpan
      : (activeWeek ? weekHours : worked)
        ? null
        : startMinutes === null || parseClockTime(end) === null
          ? null
          : copy.invalidBreak;

  // 今天这段班还剩多久：只在当前时刻落在这段班里时显示。
  let remaining: number | null = null;
  if (now && !activeWeek && startMinutes !== null && span !== undefined) {
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    for (const offset of [0, -MINUTES_PER_DAY]) {
      const elapsed = nowMinutes - (startMinutes + offset);
      if (elapsed >= 0 && elapsed < span) remaining = span - elapsed;
    }
  }

  // 起止相同在倒计时里不成立（decodeShift 会拒绝），这时不给入口。
  const countdownHref =
    !activeWeek && shiftEnd && shiftEnd !== start
      ? `/${lang}?s=${encodeShift({ start, end: shiftEnd })}&from=calculator`
      : null;

  const appHref = `${officialHomeUrl(lang)}?utm_source=off.rainif.com&utm_medium=referral&utm_campaign=work-hours-calculator`;

  const inputClass =
    // 与 TimeSelector 的输入框同一套尺寸与配色，两组输入并排时看起来是一体的。
    "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm tabular-nums ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 dark:border-gray-600 dark:bg-gray-700 dark:text-white";
  const labelClass = "mb-2 block text-sm font-medium leading-none dark:text-gray-200";
  const chipClass = (selected: boolean) =>
    `min-h-9 rounded-lg text-sm font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
      selected
        ? "bg-gray-950 text-white dark:bg-white dark:text-gray-950"
        : "bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900 dark:bg-white/[0.06] dark:text-gray-300 dark:hover:bg-white/[0.12] dark:hover:text-white"
    }`;

  return (
    <div className="space-y-4">
      <section className="rounded-[1.75rem] border border-black/[0.06] bg-white/90 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_28px_70px_-28px_rgba(15,23,42,0.22)] dark:border-white/[0.07] dark:bg-gray-900/80 dark:shadow-[0_1px_0_rgba(255,255,255,0.04)_inset,0_28px_80px_-24px_rgba(0,0,0,0.7)] sm:p-6">
        <div
          role="radiogroup"
          aria-label={`${copy.modeFinish} / ${copy.modeHours}`}
          className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-black/30"
        >
          {(
            [
              ["finish", copy.modeFinish],
              ["hours", copy.modeHours],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => changeMode(value)}
              className={`min-h-10 rounded-lg px-1.5 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 sm:px-3 ${
                mode === value
                  ? "bg-white text-gray-950 shadow-sm dark:bg-white/[0.14] dark:text-white"
                  : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {activeWeek && (
          <p className="-mb-1 mt-4 text-base font-semibold text-gray-950 dark:text-white sm:mt-6" aria-live="polite">
            {dayName(selectedDay, "long")}
          </p>
        )}

        <div className={`mt-4 grid items-end gap-3 sm:mt-6 sm:gap-4 ${
          mode === "hours" ? "min-[360px]:grid-cols-2" : "sm:grid-cols-2"
        }`}>
          {/* 与倒计时首页同一个时刻选择器（可键入 + 滚轮菜单），不用浏览器原生的
              type="time"：各浏览器的原生弹层样式不一，也和首页对不上。 */}
          <TimeSelector
            key={`start-${editorKey}`}
            id={`${id}-start`}
            label={copy.startLabel}
            value={start}
            onChange={(hour, minute) => setStart(`${hour}:${minute}`)}
          />

          {mode === "finish" ? (
            // 与 TimeSelector 同一结构（label + space-y-2 + 两格），两列的标签和输入框才对齐；
            // fieldset/legend 的默认排版会让这一列比左边高出几像素。
            <div role="group" aria-labelledby={`${id}-work-label`} className="space-y-2">
              <Label id={`${id}-work-label`} htmlFor={`${id}-work-hours`} className="dark:text-gray-200">
                {copy.workLabel}
              </Label>
              <div className="flex gap-2">
                <div className="relative w-1/2">
                  <input
                    id={`${id}-work-hours`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={23}
                    value={workHours}
                    aria-label={`${copy.workLabel} (${copy.hoursUnit})`}
                    onChange={(e) => setWorkHours(clampInt(e.target.value, 23))}
                    className={`${inputClass} pe-14`}
                  />
                  <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-gray-400">
                    {copy.hoursUnit}
                  </span>
                </div>
                <div className="relative w-1/2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={59}
                    step={5}
                    value={workMinutes}
                    aria-label={`${copy.workLabel} (${copy.minutesUnit})`}
                    onChange={(e) => setWorkMinutes(clampInt(e.target.value, 59))}
                    className={`${inputClass} pe-14`}
                  />
                  <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-gray-400">
                    {copy.minutesUnit}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <TimeSelector
              key={`end-${editorKey}`}
              id={`${id}-end`}
              label={copy.endLabel}
              value={end}
              onChange={(hour, minute) => setEnd(`${hour}:${minute}`)}
            />
          )}
        </div>

        <fieldset className="mt-4 min-w-0 sm:mt-5">
          <legend className={labelClass}>{copy.breakLabel}</legend>
          <div role="radiogroup" aria-label={copy.breakLabel} className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
            {BREAK_OPTIONS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                role="radio"
                aria-checked={breakMinutes === minutes}
                onClick={() => setBreakMinutes(minutes)}
                className={`${chipClass(breakMinutes === minutes)} px-1 sm:px-3`}
              >
                {minutes === 0 ? copy.breakNone : fill(copy.breakMinutes, { minutes })}
              </button>
            ))}
          </div>
        </fieldset>

        {mode === "hours" && !activeWeek && (
          <fieldset className="mt-4 min-w-0 sm:mt-5">
            <legend className={labelClass}>{copy.daysLabel}</legend>
            <div role="radiogroup" aria-label={copy.daysLabel} className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {DAY_OPTIONS.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={days === value}
                  onClick={() => setDays(value)}
                  className={chipClass(days === value)}
                >
                  {value}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        {mode === "hours" && (
          <div className="mt-4 flex min-h-9 items-center justify-between gap-4 sm:mt-5">
            <Label htmlFor={`${id}-vary`} className="leading-5 dark:text-gray-200">
              {copy.varyDays}
            </Label>
            <Switch id={`${id}-vary`} checked={week !== null} onCheckedChange={toggleWeek} dir="ltr" className="rtl:-scale-x-100" />
          </div>
        )}

        {activeWeek && (
          <ul className="mt-2 space-y-0.5">
            {activeWeek.map((day, index) => {
              const hours = calculateHoursWorked(day.start, day.end, day.breakMinutes);
              const name = dayName(index, "long");
              return (
                <li
                  key={index}
                  className={`flex items-center rounded-lg transition-colors ${
                    index === selectedDay
                      ? "bg-gray-100 dark:bg-white/[0.1]"
                      : "hover:bg-gray-50 dark:hover:bg-white/[0.04]"
                  }`}
                >
                  <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      checked={day.worked}
                      aria-label={name}
                      onChange={(event) => {
                        updateDay(index, { worked: event.target.checked });
                        if (event.target.checked) setSelectedDay(index);
                      }}
                      className="h-4 w-4 accent-gray-950 dark:accent-white"
                    />
                  </label>
                  <button
                    type="button"
                    aria-current={index === selectedDay || undefined}
                    onClick={() => setSelectedDay(index)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg pe-3 text-start text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 sm:gap-3"
                  >
                    <span className="w-10 shrink-0 font-medium text-gray-900 dark:text-gray-100 sm:w-12">
                      {dayName(index, "short")}
                    </span>
                    {day.worked ? (
                      <>
                        <span className="min-w-0 flex-1 whitespace-nowrap text-xs tabular-nums text-gray-500 dark:text-gray-400 sm:text-sm">
                          {formatTime(day.start)} – {formatTime(day.end)}
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                          {hours ? formatDuration(hours.paidMinutes) : "—"}
                        </span>
                      </>
                    ) : (
                      <span className="text-gray-400 dark:text-gray-500">{copy.dayOff}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div
          ref={resultRef}
          tabIndex={-1}
          className="mt-4 border-t border-gray-100 pt-4 outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-4 dark:border-gray-700/70 dark:ring-offset-gray-900 sm:mt-6 sm:pt-6"
          aria-live="polite"
        >
          {error ? (
            <p className="text-sm leading-6 text-orange-700 dark:text-orange-300">{error}</p>
          ) : mode === "finish" && finish ? (
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {copy.finishResult}
              </p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-5xl font-semibold tracking-tight tabular-nums text-gray-950 dark:text-white">
                  {formatTime(finish.end)}
                </span>
                {finish.dayOffset > 0 && (
                  <span className="rounded-md bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-700 dark:bg-orange-400/10 dark:text-orange-300">
                    {copy.nextDay}
                  </span>
                )}
              </p>
              <p className="mt-2 text-sm leading-6 text-gray-600 dark:text-gray-400">
                {fill(copy.timeAtWork, { duration: formatDuration(finish.spanMinutes) })}
              </p>
            </div>
          ) : weekHours ? (
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">{copy.weekTotal}</p>
              <p className="mt-1 text-4xl font-semibold tracking-tight tabular-nums text-gray-950 dark:text-white sm:text-5xl">
                {formatDuration(weekHours.paidMinutes)}
              </p>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                {(
                  [
                    [copy.daysWorked, String(weekHours.daysWorked)],
                    [
                      copy.breakTaken,
                      weekHours.breakMinutes > 0 ? formatDuration(weekHours.breakMinutes) : copy.breakNone,
                    ],
                    [
                      copy.dayAverage,
                      weekHours.daysWorked > 0
                        ? formatDuration(weekHours.paidMinutes / weekHours.daysWorked)
                        : "—",
                    ],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-gray-900 dark:text-gray-100">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : mode === "hours" && worked ? (
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {copy.hoursResult}
              </p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-5xl font-semibold tracking-tight tabular-nums text-gray-950 dark:text-white">
                  {formatDuration(worked.paidMinutes)}
                </span>
                {worked.overnight && (
                  <span className="rounded-md bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-700 dark:bg-orange-400/10 dark:text-orange-300">
                    {copy.nextDay}
                  </span>
                )}
              </p>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                {(
                  [
                    [copy.clockTime, formatDuration(worked.spanMinutes)],
                    [
                      copy.breakTaken,
                      worked.breakMinutes > 0 ? formatDuration(worked.breakMinutes) : copy.breakNone,
                    ],
                    [copy.perWeek, formatDuration(worked.paidMinutes * days)],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            <p className="text-5xl font-semibold text-gray-300 dark:text-gray-600">—</p>
          )}

          {!activeWeek && startMinutes !== null && span !== undefined && !error && (
            <div className="mt-6" aria-hidden="true">
              <div className="relative h-2 rounded-full bg-gray-100 dark:bg-white/[0.08]">
                {timelineSegments(startMinutes, span).map(([from, to]) => (
                  <span
                    key={from}
                    className="absolute inset-y-0 rounded-full bg-orange-500"
                    style={{
                      insetInlineStart: `${(from / MINUTES_PER_DAY) * 100}%`,
                      width: `${((to - from) / MINUTES_PER_DAY) * 100}%`,
                    }}
                  />
                ))}
                {now && (
                  <span
                    className="absolute -top-1 h-4 w-0.5 rounded-full bg-gray-900 dark:bg-white"
                    style={{
                      insetInlineStart: `${((now.getHours() * 60 + now.getMinutes()) / MINUTES_PER_DAY) * 100}%`,
                    }}
                  />
                )}
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-gray-400 dark:text-gray-500">
                {["00", "06", "12", "18", "24"].map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
            </div>
          )}

          {(countdownHref || remaining !== null) && !error && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              {remaining !== null ? (
                <p className="text-sm font-medium tabular-nums text-gray-700 dark:text-gray-300">
                  {fill(copy.toGo, { duration: formatDuration(remaining) })}
                </p>
              ) : (
                <span />
              )}
              {countdownHref && shiftEnd && (
                <a
                  href={countdownHref}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-gray-950 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-black focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2 dark:bg-white dark:text-gray-950 dark:hover:bg-gray-100 dark:focus-visible:ring-offset-gray-900"
                >
                  <Timer className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {fill(copy.startCountdown, { time: formatTime(shiftEnd) })}
                </a>
              )}
            </div>
          )}
        </div>
      </section>

      {showExamples && (
        <section className="px-1 py-4" aria-labelledby={`${id}-examples`}>
          <h2 id={`${id}-examples`} className="text-base font-semibold text-gray-900 dark:text-gray-100">
            {copy.exampleHeading}
          </h2>
          <p className="mt-1 text-sm leading-5 text-gray-600 dark:text-gray-400">{copy.exampleHint}</p>
          <table aria-labelledby={`${id}-examples`} className="mt-3 w-full table-fixed text-center text-xs tabular-nums sm:text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
                <th scope="col" className="py-2 text-start font-medium">{copy.startLabel}</th>
                {EXAMPLE_BREAKS.map((minutes) => (
                  <th key={minutes} scope="col" className="py-2 font-medium">
                    {fill(copy.breakMinutes, { minutes })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200/70 dark:divide-gray-800">
              {EXAMPLE_STARTS.map((exampleStart) => (
                <tr key={exampleStart}>
                  <th scope="row" className="text-start font-medium text-gray-900 dark:text-gray-100">
                    {formatTime(exampleStart)}
                  </th>
                  {EXAMPLE_BREAKS.map((minutes) => {
                    const example = calculateFinishTime(exampleStart, EXAMPLE_HOURS * 60, minutes);
                    if (!example) return <td key={minutes} />;
                    const active = mode === "finish" && start === exampleStart &&
                      workHours === EXAMPLE_HOURS && workMinutes === 0 && breakMinutes === minutes;
                    return (
                      <td key={minutes} className="py-0.5">
                        <button
                          type="button"
                          aria-current={active || undefined}
                          aria-label={`${copy.startLabel} ${formatTime(exampleStart)}, ${copy.breakLabel} ${fill(copy.breakMinutes, { minutes })}, ${copy.finishResult} ${formatTime(example.end)}`}
                          onClick={() => applyExample(exampleStart, minutes)}
                          className="h-10 w-full whitespace-nowrap rounded-lg font-medium text-orange-700 underline decoration-orange-700/40 underline-offset-4 transition-colors hover:bg-orange-100 focus-visible:outline-orange-500 active:bg-orange-200 aria-[current=true]:bg-orange-100 aria-[current=true]:no-underline dark:text-orange-300 dark:decoration-orange-300/40 dark:hover:bg-orange-400/10 dark:active:bg-orange-400/20 dark:aria-[current=true]:bg-orange-400/15"
                        >
                          {formatTime(example.end)}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <aside className="flex items-start gap-4 rounded-[1.75rem] border border-black/[0.06] bg-white/70 p-5 dark:border-white/[0.07] dark:bg-white/[0.03]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icon-192x192.png"
          alt=""
          width={48}
          height={48}
          className="h-12 w-12 shrink-0 rounded-[0.8rem] shadow-sm"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{copy.adEyebrow}</p>
          <h2 className="mt-0.5 font-semibold tracking-tight text-gray-950 dark:text-white">
            {copy.adTitle}
          </h2>
          <p className="mt-1 text-sm leading-6 text-gray-600 dark:text-gray-400">{copy.adBody}</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="text-xs text-gray-500 dark:text-gray-400">{PLATFORMS}</span>
            <a
              href={appHref}
              target="_blank"
              rel="noopener"
              onClick={() => track("calculator_app_open")}
              className="inline-flex items-center gap-1 text-sm font-semibold text-orange-700 underline-offset-4 transition-colors hover:text-orange-800 hover:underline dark:text-orange-300 dark:hover:text-orange-200"
            >
              {copy.adCta}
              <ArrowUpRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" />
            </a>
          </div>
        </div>
      </aside>
    </div>
  );
}
