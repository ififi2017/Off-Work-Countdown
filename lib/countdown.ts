// Pure countdown/salary helpers, kept framework-free so they can be unit tested.
import { resolveScheduleDay, type ExtendedSchedulePlan } from "./extended-schedule";

function addCalendarDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

// Build a Date on the same day as `base` at the given "HH:mm" time.
// Avoids `new Date(string)` parsing, which is inconsistent across browsers (notably Safari).
export function atTime(base: Date, time: string): Date {
  const [hours, minutes] = time.split(":").map(Number);
  const d = new Date(base);
  d.setHours(hours, minutes, 0, 0);
  return d;
}

export interface ShiftBounds {
  start: Date;
  end: Date;
}

/**
 * 一段连续的有效工作时间。所有值都是 Unix 毫秒时间戳，方便前端计算后原样
 * 写入 Tauri Store；Rust 只消费这些绝对时间戳，不重新解释班次规则。
 */
export interface ShiftSegment {
  startAtMs: number;
  endAtMs: number;
}

/**
 * 3.1 起的班次核心模型。
 *
 * `plannedEndAtMs` 保留原定下班时间；发生加班时 `overtimeEndAtMs` 才有值，
 * segments 的最后一段则延伸到实际结束时间。午休等非工作时间不出现在 segments
 * 中，因此剩余时间、进度和薪资天然使用同一套有效工时口径。
 */
export interface ShiftTimeline {
  segments: ShiftSegment[];
  plannedEndAtMs: number;
  overtimeEndAtMs: number | null;
}

// Resolve the concrete start/end of the shift containing (or nearest to) `now`.
// Overnight shifts (end <= start, e.g. 22:00–06:00) are anchored so that a
// time after midnight still belongs to the shift that started the day before.
export function getShiftBounds(
  startTime: string,
  endTime: string,
  now: Date,
  timeZone?: string | null,
  extendedSchedule?: ExtendedSchedulePlan | null
): ShiftBounds {
  if (extendedSchedule) return extendedShiftBounds(startTime, endTime, now.getTime(), timeZone, extendedSchedule);
  if (timeZone?.trim()) {
    return getShiftBoundsInZone(startTime, endTime, now.getTime(), timeZone.trim());
  }
  let start = atTime(now, startTime);
  let end = atTime(now, endTime);

  if (end <= start) {
    if (now < end) {
      // e.g. 01:00 during a 22:00–06:00 shift: it started yesterday
      start = addCalendarDays(start, -1);
    } else {
      end = addCalendarDays(end, 1);
    }
  }

  return { start, end };
}

export interface ShiftBuildOptions {
  extendedSchedule?: ExtendedSchedulePlan | null;
  breakStartTime?: string | null;
  breakDurationMinutes?: number;
  overtimeEndAtMs?: number | null;
  /**
   * Plan 024: when the overtime starts. Omitted, or at/before the planned end,
   * the last segment is stretched; later, a separate segment [start, end] is
   * appended and the gap before it is a break.
   */
  overtimeStartAtMs?: number | null;
}

export type WorkScheduleMode = "classic" | "alternating" | "rotation" | "off";

/**
 * Shared schedule configuration. Dates are local calendar anchors represented
 * as Unix milliseconds; callers must not advance them by fixed 24-hour spans.
 */
export interface WorkScheduleConfig {
  mode: WorkScheduleMode;
  extendedSchedule?: ExtendedSchedulePlan | null;
  referenceWeekStartMs?: number | null;
  referenceWeekType?: "single" | "double";
  singleWeekendWorkday?: 0 | 6;
  rotationAnchorMs?: number | null;
  rotationWorkDays?: number;
  rotationRestDays?: number;
}

function localDay(date: Date): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

function localWeekStart(date: Date): Date {
  const day = localDay(date);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

function calendarDayDifference(from: Date, to: Date): number {
  // Date.UTC over local Y/M/D components avoids DST making a calendar day 23
  // or 25 hours long.
  const fromUTC = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUTC = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUTC - fromUTC) / 86_400_000);
}

/** Resolve all supported work patterns without duplicating them in Swift. */
export function isScheduledWorkday(
  shiftStart: Date,
  workdays: number[],
  schedule?: WorkScheduleConfig | null,
  timeZone?: string | null
): boolean {
  const extended = schedule?.extendedSchedule;
  if (extended) {
    const day = resolveScheduleDay(extended, civilDateKey(shiftStart.getTime(), timeZone));
    if (day.source !== "unassigned" || !extended.fallsBackToBaseSchedule) return day.isWorkday;
  }
  const mode = schedule?.mode ?? "classic";
  if (mode === "off") return true;
  if (timeZone?.trim()) {
    return isScheduledWorkdayInZone(
      shiftStart.getTime(),
      workdays,
      schedule,
      timeZone.trim()
    );
  }
  if (mode === "classic") return isWorkday(shiftStart, workdays);

  if (mode === "alternating") {
    const weekday = shiftStart.getDay();
    if (weekday >= 1 && weekday <= 5) return true;
    const anchor = localWeekStart(
      new Date(schedule?.referenceWeekStartMs ?? shiftStart.getTime())
    );
    const week = localWeekStart(shiftStart);
    const weeksFromAnchor = Math.floor(calendarDayDifference(anchor, week) / 7);
    const anchorIsSingle = schedule?.referenceWeekType === "single";
    const isSingleWeek = Math.abs(weeksFromAnchor) % 2 === 0
      ? anchorIsSingle
      : !anchorIsSingle;
    return isSingleWeek && weekday === (schedule?.singleWeekendWorkday ?? 6);
  }

  const workLength = Math.max(1, Math.floor(schedule?.rotationWorkDays ?? 1));
  const restLength = Math.max(1, Math.floor(schedule?.rotationRestDays ?? 1));
  const anchor = localDay(
    new Date(schedule?.rotationAnchorMs ?? shiftStart.getTime())
  );
  const offset = calendarDayDifference(anchor, localDay(shiftStart));
  const cycleLength = workLength + restLength;
  const cycleDay = ((offset % cycleLength) + cycleLength) % cycleLength;
  return cycleDay < workLength;
}

export function findNextRestDate(params: {
  afterMs: number;
  workdays: number[];
  schedule?: WorkScheduleConfig | null;
  timeZone?: string | null;
}): Date | null {
  const { afterMs, workdays, schedule, timeZone } = params;
  if (timeZone?.trim()) {
    return findNextRestDateInZone(afterMs, workdays, schedule, timeZone.trim());
  }
  if (!schedule?.extendedSchedule && schedule?.mode === "off") return null;
  const cursor = localDay(new Date(afterMs));
  for (let offset = 0; offset <= 366; offset += 1) {
    const day = addCalendarDays(cursor, offset);
    if (!isScheduledWorkday(day, workdays, schedule)) return day;
  }
  return null;
}

/**
 * Plan 024: overtime that starts after the planned end becomes its own segment
 * (the gap is a break); otherwise the last segment is stretched to the end.
 */
function applyOvertimeToSegments(
  segments: ShiftSegment[],
  plannedEndAtMs: number,
  overtimeEndAtMs: number,
  overtimeStartAtMs: number | null | undefined
): ShiftSegment[] {
  if (
    typeof overtimeStartAtMs === "number" &&
    Number.isFinite(overtimeStartAtMs) &&
    overtimeStartAtMs > plannedEndAtMs &&
    overtimeStartAtMs < overtimeEndAtMs
  ) {
    return [...segments, { startAtMs: overtimeStartAtMs, endAtMs: overtimeEndAtMs }];
  }
  return segments.map((segment, index) =>
    index === segments.length - 1
      ? { ...segment, endAtMs: overtimeEndAtMs }
      : segment
  );
}

function buildTimelineFromBounds(
  start: Date,
  end: Date,
  options: ShiftBuildOptions,
  timeZone?: string | null
): ShiftTimeline {
  const plannedEndAtMs = end.getTime();
  let segments: ShiftSegment[] = [
    { startAtMs: start.getTime(), endAtMs: plannedEndAtMs },
  ];

  const breakDurationMs = Math.floor(options.breakDurationMinutes ?? 0) * 60_000;
  if (options.breakStartTime && breakDurationMs > 0) {
    const breakStartAtMs = breakStartAtMsInZone(
      start.getTime(),
      options.breakStartTime,
      timeZone
    );
    const breakEndAtMs = breakStartAtMs + breakDurationMs;
    if (
      breakStartAtMs > start.getTime() &&
      breakEndAtMs < plannedEndAtMs
    ) {
      segments = [
        { startAtMs: start.getTime(), endAtMs: breakStartAtMs },
        { startAtMs: breakEndAtMs, endAtMs: plannedEndAtMs },
      ];
    }
  }

  const overtimeEndAtMs =
    options.overtimeEndAtMs && options.overtimeEndAtMs > plannedEndAtMs
      ? options.overtimeEndAtMs
      : null;
  if (overtimeEndAtMs !== null) {
    segments = applyOvertimeToSegments(
      segments,
      plannedEndAtMs,
      overtimeEndAtMs,
      options.overtimeStartAtMs
    );
  }

  return { segments, plannedEndAtMs, overtimeEndAtMs };
}

/** 将开始/结束设置解析为分段班次。未提供选项时保持 3.0 的单段行为。 */
export function buildShiftTimeline(
  startTime: string,
  endTime: string,
  now: Date,
  options: ShiftBuildOptions = {},
  timeZone?: string | null
): ShiftTimeline {
  const { start, end } = getShiftBounds(startTime, endTime, now, timeZone, options.extendedSchedule);
  const hours = options.extendedSchedule && resolveScheduleDay(options.extendedSchedule, civilDateKey(start.getTime(), timeZone)).hours;
  return buildTimelineFromBounds(start, end, hours ? { ...options, ...hours } : options, timeZone);
}

export function extendShiftWithOvertime(
  shift: ShiftTimeline,
  overtimeEndAtMs: number,
  overtimeStartAtMs?: number | null
): ShiftTimeline {
  if (!isValidShiftTimeline(shift) || overtimeEndAtMs <= shift.plannedEndAtMs) {
    return shift;
  }
  return {
    ...shift,
    segments: applyOvertimeToSegments(
      shift.segments,
      shift.plannedEndAtMs,
      overtimeEndAtMs,
      overtimeStartAtMs
    ),
    overtimeEndAtMs,
  };
}

export function suggestOvertimeEndAtMs(
  shift: ShiftTimeline,
  nowMs: number
): number {
  if (shift.overtimeEndAtMs && shift.overtimeEndAtMs > nowMs) {
    return shift.overtimeEndAtMs;
  }
  const raw = Math.max(shift.plannedEndAtMs, nowMs) + 60 * 60 * 1000;
  return Math.ceil(raw / (15 * 60 * 1000)) * 15 * 60 * 1000;
}

export function resolveOvertimeEndAtMs(
  shift: ShiftTimeline,
  overtimeEndTime: string,
  nowMs: number
): number | null {
  // 先以原定下班日解释钟点：小于原定下班时间的选择表示跨到次日，例如
  // 18:00 下班后加班到 01:00。若这样解析后仍早于“现在”，它就是已经过去的
  // 时间，不能再偷偷多加一天——否则 19:00 时误选 18:30 会变成近 24 小时加班。
  let resolved = atTime(new Date(shift.plannedEndAtMs), overtimeEndTime);
  if (resolved.getTime() < shift.plannedEndAtMs) {
    resolved = addCalendarDays(resolved, 1);
  }
  const resolvedAtMs = resolved.getTime();
  return resolvedAtMs > Math.max(nowMs, shift.plannedEndAtMs)
    ? resolvedAtMs
    : null;
}

/**
 * The shift that still belongs on `now`'s calendar day after live bounds have
 * jumped. `getShiftBounds` uses the planned `endTime`, so a Monday 09:00–17:00
 * run that overtime'd to Tuesday 01:00 looks like Tuesday's 09:00 window at
 * 01:30; a Friday 22:00–Saturday 06:00 run looks like Saturday night after 06:00.
 *
 * Uses each candidate's effective end (`getShiftEndAtMs`), so overtime that
 * crosses midnight still settles on the end calendar day. Callers should ignore
 * a result whose start matches the live snapshot. Live windows that have
 * already opened win at the call site (`liveIsOpen`).
 */
export function findEndedShiftOnEndCalendarDay(params: {
  startTime: string;
  endTime: string;
  nowMs: number;
  workdays: number[];
  schedule?: WorkScheduleConfig | null;
  options?: ShiftBuildOptions;
  /** Midnight of a start calendar day that counts as work even if the pattern says rest. */
  forcedWorkdayStartMs?: number | null;
  timeZone?: string | null;
}): ShiftTimeline | null {
  if (params.timeZone?.trim() || params.schedule?.extendedSchedule) {
    return findEndedShiftOnEndCalendarDayInZone(params, params.timeZone?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone);
  }
  const now = new Date(params.nowMs);
  const today = localDay(now);
  const options = params.options ?? {};
  const forcedMs = params.forcedWorkdayStartMs;
  const forcedDay =
    typeof forcedMs === "number" && Number.isFinite(forcedMs)
      ? localDay(new Date(forcedMs)).getTime()
      : null;

  const startIsWorkday = (start: Date) =>
    isScheduledWorkday(start, params.workdays, params.schedule) ||
    (forcedDay != null && localDay(start).getTime() === forcedDay);

  // Today, yesterday, and the day before: a day shift plus overtime past
  // midnight, or an overnight then extended another night, both land here.
  for (let offset = 0; offset <= 2; offset += 1) {
    const day = addCalendarDays(today, -offset);
    const start = atTime(day, params.startTime);
    let end = atTime(day, params.endTime);
    if (end.getTime() <= start.getTime()) {
      end = addCalendarDays(end, 1);
    }
    if (!startIsWorkday(start)) continue;
    const timeline = buildTimelineFromBounds(start, end, options);
    const startAtMs = getShiftStartAtMs(timeline);
    const endAtMs = getShiftEndAtMs(timeline);
    if (params.nowMs >= startAtMs && params.nowMs < endAtMs) {
      return timeline;
    }
    if (
      params.nowMs >= endAtMs &&
      localDay(new Date(endAtMs)).getTime() === today.getTime()
    ) {
      return timeline;
    }
  }
  return null;
}

/**
 * The first scheduled shift that starts after `afterMs`.
 *
 * `inclusive` also accepts a shift starting exactly at `afterMs`. Pass it when
 * `afterMs` is the END of the previous shift (a three-shift rotation's
 * 16:00–00:00 then 00:00–08:00, or daily 24-hour shifts, start the next one
 * at that very instant). Leave it off for "after now": a shift that starts
 * exactly now is the current shift, never the next.
 */
export function findNextShiftTimeline(params: {
  startTime: string;
  endTime: string;
  workdays: number[];
  afterMs: number;
  inclusive?: boolean;
  schedule?: WorkScheduleConfig | null;
  options?: Omit<ShiftBuildOptions, "overtimeEndAtMs">;
  timeZone?: string | null;
}): ShiftTimeline | null {
  const { startTime, endTime, workdays, afterMs, schedule, options = {}, timeZone } = params;
  const inclusive = params.inclusive === true;
  if (timeZone?.trim() || schedule?.extendedSchedule) {
    return findNextShiftTimelineInZone(params, timeZone?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone);
  }
  if (!schedule?.extendedSchedule && schedule?.mode === "off") return null;
  if (!schedule?.extendedSchedule && (schedule?.mode ?? "classic") === "classic" && workdays.length === 0) return null;

  const cursor = new Date(afterMs);
  cursor.setHours(0, 0, 0, 0);
  for (let offset = 0; offset <= 366; offset += 1) {
    const day = addCalendarDays(cursor, offset);
    const start = atTime(day, startTime);
    if (!isScheduledWorkday(start, workdays, schedule) || (inclusive ? start.getTime() < afterMs : start.getTime() <= afterMs)) {
      continue;
    }
    let end = atTime(day, endTime);
    if (end <= start) end = addCalendarDays(end, 1);
    return buildTimelineFromBounds(start, end, options);
  }
  return null;
}

export function getShiftEndAtMs(shift: ShiftTimeline): number {
  return shift.overtimeEndAtMs ?? shift.plannedEndAtMs;
}

export function getShiftStartAtMs(shift: ShiftTimeline): number {
  return shift.segments[0]?.startAtMs ?? 0;
}

/**
 * 校验一个已经解析好的班次快照。这里不修补或重排输入，避免错误状态被静默
 * 接受后让前端与原生端产生不同结果。
 */
export function isValidShiftTimeline(shift: ShiftTimeline): boolean {
  if (shift.segments.length === 0) return false;
  if (!Number.isFinite(shift.plannedEndAtMs)) return false;
  if (
    shift.overtimeEndAtMs !== null &&
    (!Number.isFinite(shift.overtimeEndAtMs) ||
      shift.overtimeEndAtMs <= shift.plannedEndAtMs)
  ) {
    return false;
  }

  let previousEnd = Number.NEGATIVE_INFINITY;
  for (const segment of shift.segments) {
    if (
      !Number.isFinite(segment.startAtMs) ||
      !Number.isFinite(segment.endAtMs) ||
      segment.endAtMs <= segment.startAtMs ||
      segment.startAtMs < previousEnd
    ) {
      return false;
    }
    previousEnd = segment.endAtMs;
  }

  const startAtMs = getShiftStartAtMs(shift);
  const endAtMs = getShiftEndAtMs(shift);
  const lastSegment = shift.segments[shift.segments.length - 1];
  if (shift.plannedEndAtMs <= startAtMs || endAtMs !== lastSegment.endAtMs) {
    return false;
  }
  if (
    shift.plannedEndAtMs > lastSegment.startAtMs &&
    shift.plannedEndAtMs <= lastSegment.endAtMs
  ) {
    return true;
  }
  // Plan 024: overtime appended after a gap. The planned end closes the
  // second-to-last segment, and the last one starts after it.
  if (shift.overtimeEndAtMs === null || shift.segments.length < 2) return false;
  const before = shift.segments[shift.segments.length - 2];
  return (
    shift.plannedEndAtMs > before.startAtMs &&
    shift.plannedEndAtMs === before.endAtMs &&
    lastSegment.startAtMs > shift.plannedEndAtMs
  );
}

/** 班次包含的有效工作时长；午休等 segments 间隙不计入。 */
export function getShiftDurationMs(shift: ShiftTimeline): number {
  if (!isValidShiftTimeline(shift)) return 0;
  return shift.segments.reduce(
    (total, segment) => total + segment.endAtMs - segment.startAtMs,
    0
  );
}

/** 原定班次的有效工时。加班延长最后一个 segment 后仍以 plannedEnd 为界截断。 */
export function getPlannedShiftDurationMs(shift: ShiftTimeline): number {
  if (!isValidShiftTimeline(shift)) return 0;
  return shift.segments.reduce((total, segment) => {
    const endAtMs = Math.min(segment.endAtMs, shift.plannedEndAtMs);
    return total + Math.max(0, endAtMs - segment.startAtMs);
  }, 0);
}

/** 截止某时刻已经过去的有效工作时长；位于间隙时数值保持不变。 */
export function getShiftElapsedMs(
  shift: ShiftTimeline,
  nowMs: number
): number {
  if (!isValidShiftTimeline(shift)) return 0;
  return shift.segments.reduce((total, segment) => {
    const duration = segment.endAtMs - segment.startAtMs;
    const elapsed = Math.min(duration, Math.max(0, nowMs - segment.startAtMs));
    return total + elapsed;
  }, 0);
}

/**
 * 当前时刻若落在两个 segment 之间的休息区间，返回该区间的结束时间；否则返回 null。
 *
 * 休息区间是 segments 之间的空隙——午休本来就不进 segments，所以这里不需要
 * 知道「午休」这个业务概念，只看时间轴上的洞。
 */
export function getActiveBreakEndAtMs(
  shift: ShiftTimeline,
  nowMs: number
): number | null {
  for (let index = 0; index < shift.segments.length - 1; index += 1) {
    const gapStart = shift.segments[index].endAtMs;
    const gapEnd = shift.segments[index + 1].startAtMs;
    if (gapEnd > gapStart && nowMs >= gapStart && nowMs < gapEnd) {
      return gapEnd;
    }
  }
  return null;
}

/**
 * Ends the break `nowMs` falls in: the next stretch of work starts now. The
 * planned end does not move, so the rest of the break becomes working time and
 * progress reaches 100% at the same end as before. The time won back is paid
 * like overtime, at the original rate: price the day with
 * `getBreakEndedEarlyDailySalary` (an hourly wage already pays the extra
 * minutes). Outside a break the shift comes back unchanged.
 */
export function endActiveBreakEarly(
  shift: ShiftTimeline,
  nowMs: number
): ShiftTimeline {
  if (!isValidShiftTimeline(shift) || !Number.isFinite(nowMs)) return shift;
  for (let index = 0; index < shift.segments.length - 1; index += 1) {
    const gapStart = shift.segments[index].endAtMs;
    const next = shift.segments[index + 1];
    if (next.startAtMs > gapStart && nowMs >= gapStart && nowMs < next.startAtMs) {
      const segments = shift.segments.slice();
      segments[index + 1] = { ...next, startAtMs: nowMs };
      // A break ended the moment it began leaves nothing between the two.
      if (nowMs === gapStart) {
        segments.splice(index, 2, { startAtMs: shift.segments[index].startAtMs, endAtMs: next.endAtMs });
      }
      return { ...shift, segments };
    }
  }
  return shift;
}

export function getShiftRemainingMs(
  shift: ShiftTimeline,
  nowMs: number
): number {
  return Math.max(
    0,
    getShiftDurationMs(shift) - getShiftElapsedMs(shift, nowMs)
  );
}

export function calculateTimelineProgress(
  shift: ShiftTimeline,
  nowMs: number
): number {
  const duration = getShiftDurationMs(shift);
  if (duration <= 0) return 0;
  return Math.max(
    0,
    Math.min(100, (getShiftElapsedMs(shift, nowMs) / duration) * 100)
  );
}

/** The default and the "paid at the usual rate" overtime multiplier. */
export const DEFAULT_OVERTIME_PAY_MULTIPLIER = 1;

/**
 * Plan 024: the overtime pay multiplier as stored. 0 means unpaid overtime;
 * otherwise 0.5 to 5 in 0.1 steps. Anything else (NaN, negative, 0.3, 5.1,
 * 1.55, non-numbers) falls back to 1, the original hourly rate.
 */
export function normalizeOvertimePayMultiplier(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_OVERTIME_PAY_MULTIPLIER;
  }
  const tenths = Math.round(value * 10);
  if (Math.abs(value * 10 - tenths) > 1e-9) return DEFAULT_OVERTIME_PAY_MULTIPLIER;
  if (tenths === 0) return 0;
  if (tenths < 5 || tenths > 50) return DEFAULT_OVERTIME_PAY_MULTIPLIER;
  return tenths / 10;
}

/**
 * Plan 030: which overtime setting a day without its own choice follows.
 * `restDay` is a day the schedule left free; `holiday` is a statutory holiday.
 */
export type OvertimeDayKind = "workday" | "restDay" | "holiday";

/** Plan 030: the three overtime pay settings, one per kind of day. */
export interface OvertimePaySettings {
  workday: number;
  restDay: number;
  holiday: number;
}

export const DEFAULT_OVERTIME_PAY_SETTINGS: OvertimePaySettings = {
  workday: DEFAULT_OVERTIME_PAY_MULTIPLIER,
  restDay: DEFAULT_OVERTIME_PAY_MULTIPLIER,
  holiday: DEFAULT_OVERTIME_PAY_MULTIPLIER,
};

/**
 * Plan 030: the kind of day. A statutory holiday comes first; everything else
 * follows the schedule of that day. `holiday` is the day's entry in the
 * bundled holiday data for the region the schedule of that day used, or null
 * when there is no region, no data for the year or no entry for the day.
 *
 * - A day off is a statutory holiday when the region lists none
 *   (`isStatutory` null: it has no rest days moved next to a holiday) or lists
 *   this day.
 * - A makeup working day and a rest day moved next to a holiday are not
 *   decided here. A schedule that follows the holiday calendar already works
 *   the first and rests on the second, so the schedule gives the same answer;
 *   a roster that does not follow it (a shift worker rostered on the moved
 *   rest day, or resting on the makeup day) is read as rostered.
 */
export function overtimeDayKind(params: {
  isPlannedRestDay: boolean;
  holiday?: { isWorkday: boolean; isStatutory?: boolean | null } | null;
}): OvertimeDayKind {
  const holiday = params.holiday;
  if (holiday && !holiday.isWorkday && holiday.isStatutory !== false) return "holiday";
  return params.isPlannedRestDay ? "restDay" : "workday";
}

/** Whether `value` is a multiplier as stored: 0, or 0.5 to 5 in 0.1 steps. */
export function isOvertimePayMultiplier(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
    && normalizeOvertimePayMultiplier(value) === value;
}

/**
 * Plan 030: the multiplier one stretch of overtime is paid at. A multiplier
 * chosen for that overtime wins and stays whatever the settings become. With
 * none chosen (null, omitted or not a stored multiplier) the day's kind picks
 * the setting. Every source of overtime uses this: a declaration, hours
 * automation adopted past the plan, and work on a day the plan left free.
 */
export function resolveOvertimePayMultiplier(
  chosen: unknown,
  kind: OvertimeDayKind | null | undefined,
  settings?: Partial<OvertimePaySettings> | null
): number {
  if (isOvertimePayMultiplier(chosen)) return chosen;
  const setting = kind === "holiday" ? settings?.holiday
    : kind === "restDay" ? settings?.restDay
    : settings?.workday;
  return normalizeOvertimePayMultiplier(setting ?? DEFAULT_OVERTIME_PAY_MULTIPLIER);
}

/**
 * 按原时薪线性外推的计薪比例。正常班次结束为 1；发生加班时可以大于 1。
 * 午休不在 segments 内，所以休息期间 elapsed 保持不变。
 *
 * `overtimeMultiplier` (plan 024) scales the effective time beyond the planned
 * end: (elapsed up to plannedEnd + m × elapsed beyond it) / planned duration.
 * 1 (the default) is bit-for-bit the unscaled `elapsed / planned`.
 *
 * `scheduledMs` (plan 030 §4A) is the length of the day the schedule set,
 * without an early start. Regular pay stops there, and the ratio is measured
 * against it. Omitted, it is the timeline's own planned length.
 *
 * `regularMultiplier` (plan 030) scales the time up to the planned end. A
 * shift started on a day the plan left free is overtime from its first
 * minute, so the caller passes that day's multiplier here as well and the
 * running figure matches what Records pays for the day. 1 (the default)
 * leaves the result bit-for-bit what it was.
 */
export function calculateTimelinePayRatio(
  shift: ShiftTimeline,
  nowMs: number,
  overtimeMultiplier: number = DEFAULT_OVERTIME_PAY_MULTIPLIER,
  regularMultiplier: number = DEFAULT_OVERTIME_PAY_MULTIPLIER,
  scheduledMs?: number | null
): number {
  const plannedDuration = getPlannedShiftDurationMs(shift);
  if (plannedDuration <= 0) return 0;
  const elapsed = getShiftElapsedMs(shift, nowMs);
  const multiplier = normalizeOvertimePayMultiplier(overtimeMultiplier);
  const regularScale = normalizeOvertimePayMultiplier(regularMultiplier);
  // Plan 030 §4A: a shift started early runs longer than the day the
  // schedule set, yet pays no more than that day. Regular time is paid up to
  // the scheduled length; what is left until the planned end is unpaid and is
  // not overtime. Overtime is still the time past the planned end.
  const scheduled = typeof scheduledMs === "number" && Number.isFinite(scheduledMs) && scheduledMs > 0
    ? scheduledMs
    : plannedDuration;
  if (scheduled === plannedDuration && multiplier === 1 && regularScale === 1) {
    return Math.max(0, elapsed / plannedDuration);
  }
  const beforeEnd = Math.min(elapsed, plannedDuration);
  const regular = Math.min(beforeEnd, scheduled);
  return Math.max(0, (regularScale * regular + multiplier * (elapsed - beforeEnd)) / scheduled);
}

/**
 * Effective time worked beyond the planned end at `nowMs` (lunch gaps and
 * overnight runs are already excluded by the segments). 0 outside overtime.
 */
export function overtimeElapsedMs(shift: ShiftTimeline | null, nowMs: number): number {
  if (!shift?.overtimeEndAtMs || !Number.isFinite(nowMs)) return 0;
  const planned = getPlannedShiftDurationMs(shift);
  if (!Number.isFinite(planned) || planned <= 0) return 0;
  const elapsed = getShiftElapsedMs(shift, nowMs);
  if (!Number.isFinite(elapsed)) return 0;
  return Math.max(0, elapsed - planned);
}

export interface OvertimeRateComparison {
  elapsedOvertimeMs: number;
  /** Daily pay spread over every effective hour worked so far, or null. */
  unpaidHourlyRate: number | null;
  /** How much lower that rate is than the planned-hours rate, in percent. */
  unpaidRateDecreasePercent: number | null;
}

/**
 * The "if overtime is unpaid" comparison: the fixed daily amount over the
 * effective hours elapsed, and how far below the usual hourly rate that is.
 * Null when the shift is not in overtime. The rate fields are null while the
 * overtime is zero-length or there is no usable daily salary.
 */
export function overtimeRateComparison(
  shift: ShiftTimeline | null,
  nowMs: number,
  dailySalary: number | null
): OvertimeRateComparison | null {
  if (!shift?.overtimeEndAtMs || !Number.isFinite(nowMs)) return null;
  const plannedMs = getPlannedShiftDurationMs(shift);
  if (!Number.isFinite(plannedMs) || plannedMs <= 0) return null;
  const elapsedMs = getShiftElapsedMs(shift, nowMs);
  if (!Number.isFinite(elapsedMs)) return null;
  const elapsedOvertimeMs = Math.max(0, elapsedMs - plannedMs);
  const result: OvertimeRateComparison = {
    elapsedOvertimeMs,
    unpaidHourlyRate: null,
    unpaidRateDecreasePercent: null,
  };
  if (
    elapsedOvertimeMs === 0 ||
    dailySalary === null ||
    !Number.isFinite(dailySalary) ||
    dailySalary <= 0
  ) {
    return result;
  }
  // Lunch is already excluded and elapsedMs already stops at the effective end.
  const hourlyRate = dailySalary / (elapsedMs / (60 * 60 * 1000));
  const decreasePercent = (1 - 1 / calculateTimelinePayRatio(shift, nowMs)) * 100;
  if (!Number.isFinite(hourlyRate) || !Number.isFinite(decreasePercent)) return result;
  result.unpaidHourlyRate = hourlyRate;
  result.unpaidRateDecreasePercent = decreasePercent;
  return result;
}

// Percentage of the shift already worked, clamped to [0, 100].
export function calculateProgress(
  startTime: string,
  endTime: string,
  now: Date
): number {
  return calculateTimelineProgress(
    buildShiftTimeline(startTime, endTime, now),
    now.getTime()
  );
}

// 班次时长（小时）。跨零点的班次按次日结束计算，与 getShiftBounds 的口径一致。
// 与具体日期无关，因此不需要 `now`——预设页在构建期就要算出每日/每周工时。
export function getShiftLengthHours(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  let minutes = eh * 60 + em - (sh * 60 + sm);
  if (minutes <= 0) minutes += 24 * 60;
  return minutes / 60;
}

// 工作日。用 JS 的 getDay() 口径：0 = 周日，6 = 周六。默认周一至周五。
export const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5];

export function serializeWorkdays(days: number[]): string {
  return [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort().join(",");
}

// 解析存储值。空字符串是合法输入，表示「一天都不上班」，必须与「没存过」
// 区分开——后者才回落到默认值。
export function parseWorkdays(raw: string | null | undefined): number[] {
  if (raw === null || raw === undefined) return DEFAULT_WORKDAYS;
  if (raw.trim() === "") return [];
  const parsed = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  return [...new Set(parsed)].sort();
}

/**
 * 判断某个班次是否落在工作日。
 *
 * 注意传入的应当是班次的**开始时刻**而非「现在」：22:00–06:00 的夜班，
 * 凌晨两点时「今天」已经是周六，但这一班属于周五。用 getShiftBounds 解析出
 * 的 start 判断才符合直觉。
 */
export function isWorkday(shiftStart: Date, workdays: number[]): boolean {
  return workdays.includes(shiftStart.getDay());
}

export const DEFAULT_MONTHLY_WORKING_DAYS = 21.75;

/**
 * How pay is set. `hourly` pays the amount for each effective hour (lunch and
 * other breaks excluded), so a day is worth the rate times that day's planned
 * effective hours and the annual bonus does not apply.
 */
export type SalaryType = "monthly" | "daily" | "hourly";

const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * How a monthly salary becomes daily pay. `fixed` divides by the configured
 * monthly working days; `scheduledMonth` divides each civil month by its own
 * scheduled workday count. Daily salaries ignore it.
 */
export type DailySalaryBasis = "fixed" | "scheduledMonth";

/**
 * The monthly divisor for one month: its scheduled workday count when the
 * basis asks for it and there is at least one, otherwise the fixed setting
 * (a manual-mode schedule or a month with no workdays has no count to use).
 */
export function resolveMonthlyDivisor(
  monthlyWorkingDays: number,
  basis: DailySalaryBasis | null | undefined,
  scheduledWorkdays: number | null | undefined
): number {
  if (
    basis === "scheduledMonth" &&
    typeof scheduledWorkdays === "number" &&
    Number.isFinite(scheduledWorkdays) &&
    scheduledWorkdays >= 1
  ) {
    return scheduledWorkdays;
  }
  return monthlyWorkingDays;
}

/**
 * `scheduledMonthDays` replaces `monthlyWorkingDays` as the divisor when it is
 * at least 1 (see `resolveMonthlyDivisor`); omitted, nothing changes.
 *
 * An `hourly` amount needs `plannedEffectiveMs`, the planned effective
 * duration of the day being paid (`getPlannedShiftDurationMs`); without a
 * positive one there is no daily figure.
 */
export function getDailySalary(
  amount: string,
  type: SalaryType,
  monthlyWorkingDays: number = DEFAULT_MONTHLY_WORKING_DAYS,
  annualBonusMonths: number = 0,
  scheduledMonthDays?: number | null,
  plannedEffectiveMs?: number | null
): number | null {
  if (!amount.trim()) return null;
  const parsed = Number(amount);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  if (type === "hourly") {
    if (
      typeof plannedEffectiveMs !== "number" ||
      !Number.isFinite(plannedEffectiveMs) ||
      plannedEffectiveMs <= 0
    ) {
      return null;
    }
    const daily = parsed * (plannedEffectiveMs / MS_PER_HOUR);
    return Number.isFinite(daily) ? daily : null;
  }
  if (!Number.isFinite(annualBonusMonths) || annualBonusMonths < 0) {
    return null;
  }
  const annualizedMultiplier = 1 + annualBonusMonths / 12;
  if (type === "daily") {
    const daily = parsed * annualizedMultiplier;
    return Number.isFinite(daily) ? daily : null;
  }
  const divisor = resolveMonthlyDivisor(
    monthlyWorkingDays,
    scheduledMonthDays == null ? null : "scheduledMonth",
    scheduledMonthDays
  );
  if (
    !Number.isFinite(divisor) ||
    divisor <= 0 ||
    divisor > 31
  ) {
    return null;
  }
  const daily = (parsed / divisor) * annualizedMultiplier;
  return Number.isFinite(daily) ? daily : null;
}

/**
 * A day's pay once its break was ended early (`endActiveBreakEarly`), paid
 * like overtime at the original rate: the time won back earns the day's own
 * hourly rate, `dailySalary` over `plannedBeforeMs` (the planned effective
 * duration before the break was ended). `plannedAfterMs` is the reshaped
 * shift's. Earnings, this times the reshaped shift's pay ratio, are then
 * `dailySalary` × effective time worked / `plannedBeforeMs`: they never drop
 * when the break ends early and pass the day's planned amount by the time won
 * back, as overtime does. An hourly wage comes back unchanged, since
 * `getDailySalary` over the reshaped shift's planned time already pays it.
 */
export function getBreakEndedEarlyDailySalary(
  dailySalary: number | null,
  type: SalaryType,
  plannedBeforeMs: number,
  plannedAfterMs: number
): number | null {
  if (dailySalary === null || type === "hourly") return dailySalary;
  if (
    !Number.isFinite(plannedBeforeMs) ||
    plannedBeforeMs <= 0 ||
    !Number.isFinite(plannedAfterMs) ||
    plannedAfterMs <= plannedBeforeMs
  ) {
    return dailySalary;
  }
  const pay = dailySalary * (plannedAfterMs / plannedBeforeMs);
  return Number.isFinite(pay) ? pay : null;
}

/**
 * Monthly gross equivalent used when a daily setting seeds the life profile.
 * With the `scheduledMonth` basis a monthly salary is already the nominal
 * amount, so only the bonus share is added.
 */
export function getMonthlySalaryEquivalent(
  amount: string,
  type: SalaryType,
  monthlyWorkingDays: number = DEFAULT_MONTHLY_WORKING_DAYS,
  annualBonusMonths: number = 0,
  basis?: DailySalaryBasis | null,
  plannedEffectiveMs?: number | null
): number | null {
  if (basis === "scheduledMonth" && type === "monthly") {
    return getDailySalary(amount, "monthly", 1, annualBonusMonths);
  }
  if (
    !Number.isFinite(monthlyWorkingDays) ||
    monthlyWorkingDays <= 0 ||
    monthlyWorkingDays > 31
  ) return null;
  const daily = getDailySalary(amount, type, monthlyWorkingDays, annualBonusMonths, null, plannedEffectiveMs);
  if (daily === null) return null;
  const monthly = daily * monthlyWorkingDays;
  return Number.isFinite(monthly) ? monthly : null;
}

/**
 * Civil midnight on the first day of the month containing `ms`, shifted by
 * `monthOffset` months, in `timeZone` (the runtime's zone when omitted).
 */
export function civilMonthStartMs(
  ms: number,
  timeZone?: string | null,
  monthOffset = 0
): number {
  const zone = timeZone?.trim();
  const civil = zone
    ? zonedCivil(ms, zone)
    : (() => {
        const date = new Date(ms);
        return { year: date.getFullYear(), month: date.getMonth() + 1 };
      })();
  const index = civil.year * 12 + (civil.month - 1) + monthOffset;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  if (!zone) return new Date(year, month - 1, 1, 0, 0, 0, 0).getTime();
  return zonedTimeToUtcMs(year, month, 1, 0, 0, zone);
}

export interface ScheduleDayExpansion {
  dayKey: string;
  shiftAnchorStartAtMs: number;
  isWorkday: boolean;
  segments: ShiftSegment[];
}

function localDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface ZonedCivil {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

const zonedFormatters = new Map<string, Intl.DateTimeFormat>();
const zonedUtcMsCache = new Map<string, number>();

function zonedFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = zonedFormatters.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  zonedFormatters.set(timeZone, formatter);
  return formatter;
}

function zonedCivil(ms: number, timeZone: string): ZonedCivil {
  const parts = Object.fromEntries(
    zonedFormatter(timeZone)
      .formatToParts(new Date(ms))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  return {
    year,
    month,
    day,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

function zonedOffsetMs(instantMs: number, timeZone: string): number {
  const civil = zonedCivil(instantMs, timeZone);
  return (
    Date.UTC(
      civil.year,
      civil.month - 1,
      civil.day,
      civil.hour,
      civil.minute,
      civil.second
    ) - instantMs
  );
}

function zonedTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  const cacheKey = `${timeZone}|${year}-${month}-${day} ${hour}:${minute}`;
  const cached = zonedUtcMsCache.get(cacheKey);
  if (cached !== undefined) return cached;

  // Treat the input as a civil clock reading, not as a UTC timestamp to be
  // corrected twice.  The latter fails in a spring-forward gap (02:30 can
  // land at 01:30) and is unstable in a fall-back fold.  Probe the offsets
  // around the guess, then verify candidates by formatting them back in the
  // requested zone.  In a fold the earlier instant is the stable policy.
  const civil = Date.UTC(year, month - 1, day, hour, minute, 0);
  const probes = [0, -6, 6, -24, 24, -48, 48].map(
    (hours) => civil + hours * 3_600_000
  );
  const offsets = new Set(probes.map((probe) => zonedOffsetMs(probe, timeZone)));
  const exactCandidates = (civilMs: number, civilParts: ZonedCivil) =>
    [...offsets]
    .map((offset) => civilMs - offset)
    .filter((candidate) => {
      const actual = zonedCivil(candidate, timeZone);
      return (
        actual.year === civilParts.year &&
        actual.month === civilParts.month &&
        actual.day === civilParts.day &&
        actual.hour === civilParts.hour &&
        actual.minute === civilParts.minute
      );
    })
    .sort((left, right) => left - right);
  const candidates = exactCandidates(civil, { year, month, day, hour, minute, second: 0, weekday: 0 });
  if (candidates.length > 0) {
    zonedUtcMsCache.set(cacheKey, candidates[0]);
    return candidates[0];
  }

  // The civil time is in a DST gap.  Advance by civil minutes until the next
  // representable reading (normally the transition boundary).  This also
  // makes the policy explicit and testable instead of allowing Foundation /
  // Intl to normalize the clock backwards.
  for (let delta = 1; delta <= 24 * 60; delta += 1) {
    const next = new Date(civil + delta * 60_000);
    const nextParts = {
      year: next.getUTCFullYear(),
      month: next.getUTCMonth() + 1,
      day: next.getUTCDate(),
      hour: next.getUTCHours(),
      minute: next.getUTCMinutes(),
      second: 0,
      weekday: 0,
    };
    const resolved = exactCandidates(next.getTime(), nextParts);
    if (resolved.length > 0) {
      zonedUtcMsCache.set(cacheKey, resolved[0]);
      return resolved[0];
    }
  }
  // A valid IANA zone should always resolve within a day. Keep a loud,
  // deterministic fallback for malformed/runtime-provided zones.
  zonedUtcMsCache.set(cacheKey, civil);
  return civil;
}

function addZonedCivilDays(
  year: number,
  month: number,
  day: number,
  days: number
): { year: number; month: number; day: number } {
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };
}

function compareCivil(
  left: { year: number; month: number; day: number },
  right: { year: number; month: number; day: number }
): number {
  if (left.year !== right.year) return left.year - right.year;
  if (left.month !== right.month) return left.month - right.month;
  return left.day - right.day;
}

function zonedDayKey(ms: number, timeZone: string): string {
  const civil = zonedCivil(ms, timeZone);
  return `${civil.year}-${String(civil.month).padStart(2, "0")}-${String(civil.day).padStart(2, "0")}`;
}

function zonedDayDifference(
  fromMs: number,
  toMs: number,
  timeZone: string
): number {
  const from = zonedCivil(fromMs, timeZone);
  const to = zonedCivil(toMs, timeZone);
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) -
      Date.UTC(from.year, from.month - 1, from.day)) /
      86_400_000
  );
}

export function zonedWeekStartMs(ms: number, timeZone: string): number {
  const civil = zonedCivil(ms, timeZone);
  const start = addZonedCivilDays(
    civil.year,
    civil.month,
    civil.day,
    -((civil.weekday + 6) % 7)
  );
  return zonedTimeToUtcMs(start.year, start.month, start.day, 0, 0, timeZone);
}

function parseClock(time: string): { hour: number; minute: number } {
  const [hour, minute] = time.split(":").map(Number);
  return { hour, minute };
}

export function zonedYearStartMs(ms: number, timeZone: string): number {
  const civil = zonedCivil(ms, timeZone);
  return zonedTimeToUtcMs(civil.year, 1, 1, 0, 0, timeZone);
}

export function isScheduledWorkdayInZone(
  shiftStartMs: number,
  workdays: number[],
  schedule: WorkScheduleConfig | null | undefined,
  timeZone: string
): boolean {
  const extended = schedule?.extendedSchedule;
  if (extended) {
    const day = resolveScheduleDay(extended, civilDateKey(shiftStartMs, timeZone));
    if (day.source !== "unassigned" || !extended.fallsBackToBaseSchedule) return day.isWorkday;
  }
  const mode = schedule?.mode ?? "classic";
  if (mode === "off") return false;
  const weekday = zonedCivil(shiftStartMs, timeZone).weekday;
  if (mode === "classic") return workdays.includes(weekday);

  if (mode === "alternating") {
    if (weekday >= 1 && weekday <= 5) return true;
    const anchor = zonedWeekStartMs(
      schedule?.referenceWeekStartMs ?? shiftStartMs,
      timeZone
    );
    const week = zonedWeekStartMs(shiftStartMs, timeZone);
    const weeksFromAnchor = Math.floor(
      zonedDayDifference(anchor, week, timeZone) / 7
    );
    const anchorIsSingle = schedule?.referenceWeekType === "single";
    const isSingleWeek =
      Math.abs(weeksFromAnchor) % 2 === 0 ? anchorIsSingle : !anchorIsSingle;
    return isSingleWeek && weekday === (schedule?.singleWeekendWorkday ?? 6);
  }

  const workLength = Math.max(1, Math.floor(schedule?.rotationWorkDays ?? 1));
  const restLength = Math.max(1, Math.floor(schedule?.rotationRestDays ?? 1));
  const anchorMs = schedule?.rotationAnchorMs ?? shiftStartMs;
  const offset = zonedDayDifference(anchorMs, shiftStartMs, timeZone);
  const cycleLength = workLength + restLength;
  const cycleDay = ((offset % cycleLength) + cycleLength) % cycleLength;
  return cycleDay < workLength;
}

export function startOfCivilDayMs(
  ms: number,
  timeZone?: string | null
): number {
  const zone = timeZone?.trim();
  if (!zone) {
    const day = new Date(ms);
    day.setHours(0, 0, 0, 0);
    return day.getTime();
  }
  const civil = zonedCivil(ms, zone);
  return zonedTimeToUtcMs(civil.year, civil.month, civil.day, 0, 0, zone);
}

export function addCivilDaysMs(
  ms: number,
  days: number,
  timeZone?: string | null
): number {
  const zone = timeZone?.trim();
  if (!zone) {
    return addCalendarDays(new Date(ms), days).getTime();
  }
  const civil = zonedCivil(ms, zone);
  const next = addZonedCivilDays(civil.year, civil.month, civil.day, days);
  return zonedTimeToUtcMs(
    next.year,
    next.month,
    next.day,
    civil.hour,
    civil.minute,
    zone
  );
}

function breakStartAtMsInZone(
  startAtMs: number,
  breakStartTime: string,
  timeZone?: string | null
): number {
  const zone = timeZone?.trim();
  if (!zone) {
    let breakStart = atTime(new Date(startAtMs), breakStartTime);
    if (breakStart.getTime() < startAtMs) {
      breakStart = addCalendarDays(breakStart, 1);
    }
    return breakStart.getTime();
  }
  const startCivil = zonedCivil(startAtMs, zone);
  const clock = parseClock(breakStartTime);
  let breakStartAtMs = zonedTimeToUtcMs(
    startCivil.year,
    startCivil.month,
    startCivil.day,
    clock.hour,
    clock.minute,
    zone
  );
  if (breakStartAtMs < startAtMs) {
    const next = addZonedCivilDays(
      startCivil.year,
      startCivil.month,
      startCivil.day,
      1
    );
    breakStartAtMs = zonedTimeToUtcMs(
      next.year,
      next.month,
      next.day,
      clock.hour,
      clock.minute,
      zone
    );
  }
  return breakStartAtMs;
}

function getShiftBoundsInZone(
  startTime: string,
  endTime: string,
  nowMs: number,
  timeZone: string
): ShiftBounds {
  const civil = zonedCivil(nowMs, timeZone);
  const startClock = parseClock(startTime);
  const endClock = parseClock(endTime);
  let startAtMs = zonedTimeToUtcMs(
    civil.year,
    civil.month,
    civil.day,
    startClock.hour,
    startClock.minute,
    timeZone
  );
  let endAtMs = zonedTimeToUtcMs(
    civil.year,
    civil.month,
    civil.day,
    endClock.hour,
    endClock.minute,
    timeZone
  );
  if (endAtMs <= startAtMs) {
    const startMinutes = startClock.hour * 60 + startClock.minute;
    const endMinutes = endClock.hour * 60 + endClock.minute;
    // A DST spring-forward gap can legalize two same-day clocks onto one
    // instant. That is not an overnight shift; treating it as one invented
    // a ~24 hour day.
    if (endMinutes > startMinutes) {
      return { start: new Date(startAtMs), end: new Date(startAtMs) };
    }
    if (nowMs < endAtMs) {
      const previous = addZonedCivilDays(civil.year, civil.month, civil.day, -1);
      startAtMs = zonedTimeToUtcMs(
        previous.year,
        previous.month,
        previous.day,
        startClock.hour,
        startClock.minute,
        timeZone
      );
    } else {
      const next = addZonedCivilDays(civil.year, civil.month, civil.day, 1);
      endAtMs = zonedTimeToUtcMs(
        next.year,
        next.month,
        next.day,
        endClock.hour,
        endClock.minute,
        timeZone
      );
    }
  }
  return { start: new Date(startAtMs), end: new Date(endAtMs) };
}

function findNextRestDateInZone(
  afterMs: number,
  workdays: number[],
  schedule: WorkScheduleConfig | null | undefined,
  timeZone: string
): Date | null {
  if (!schedule?.extendedSchedule && schedule?.mode === "off") return null;
  const startCivil = zonedCivil(afterMs, timeZone);
  for (let offset = 0; offset <= 366; offset += 1) {
    const day = addZonedCivilDays(
      startCivil.year,
      startCivil.month,
      startCivil.day,
      offset
    );
    const dayStartMs = zonedTimeToUtcMs(
      day.year,
      day.month,
      day.day,
      0,
      0,
      timeZone
    );
    if (!isScheduledWorkdayInZone(dayStartMs, workdays, schedule, timeZone)) {
      return new Date(dayStartMs);
    }
  }
  return null;
}

function findEndedShiftOnEndCalendarDayInZone(
  params: {
    startTime: string;
    endTime: string;
    nowMs: number;
    workdays: number[];
    schedule?: WorkScheduleConfig | null;
    options?: ShiftBuildOptions;
    forcedWorkdayStartMs?: number | null;
  },
  timeZone: string
): ShiftTimeline | null {
  const todayMs = startOfCivilDayMs(params.nowMs, timeZone);
  const options = params.options ?? {};
  const forcedMs = params.forcedWorkdayStartMs;
  const forcedDay =
    typeof forcedMs === "number" && Number.isFinite(forcedMs)
      ? startOfCivilDayMs(forcedMs, timeZone)
      : null;
  // `isScheduledWorkday`, not the zoned helper directly: manual (`off`) mode
  // has no rest pattern, so every day is eligible here exactly as it is on the
  // local path. `isScheduledWorkdayInZone` answers the opposite for `off`
  // because `expandScheduleRange` needs manual days to expand as rest.
  const startIsWorkday = (startAtMs: number) =>
    isScheduledWorkday(
      new Date(startAtMs),
      params.workdays,
      params.schedule,
      timeZone
    ) ||
    (forcedDay != null && startOfCivilDayMs(startAtMs, timeZone) === forcedDay);

  for (let offset = 0; offset <= 2; offset += 1) {
    const dayMs = addCivilDaysMs(todayMs, -offset, timeZone);
    const civil = zonedCivil(dayMs, timeZone);
    const { start, end } = getShiftBounds(
      params.startTime, params.endTime,
      new Date(zonedTimeToUtcMs(civil.year, civil.month, civil.day, 12, 0, timeZone)),
      timeZone, params.schedule?.extendedSchedule
    );
    if (end.getTime() <= start.getTime()) continue;
    if (!startIsWorkday(start.getTime())) continue;
    const hours = params.schedule?.extendedSchedule && resolveScheduleDay(params.schedule.extendedSchedule, civilDateKey(start.getTime(), timeZone)).hours;
    const timeline = buildTimelineFromBounds(start, end, hours ? { ...options, ...hours } : options, timeZone);
    const startAtMs = getShiftStartAtMs(timeline);
    const endAtMs = getShiftEndAtMs(timeline);
    if (params.nowMs >= startAtMs && params.nowMs < endAtMs) {
      return timeline;
    }
    if (
      params.nowMs >= endAtMs &&
      startOfCivilDayMs(endAtMs, timeZone) === todayMs
    ) {
      return timeline;
    }
  }
  return null;
}

function findNextShiftTimelineInZone(
  params: {
    startTime: string;
    endTime: string;
    workdays: number[];
    afterMs: number;
    inclusive?: boolean;
    schedule?: WorkScheduleConfig | null;
    options?: Omit<ShiftBuildOptions, "overtimeEndAtMs">;
  },
  timeZone: string
): ShiftTimeline | null {
  const { startTime, endTime, workdays, afterMs, schedule, options = {} } = params;
  const inclusive = params.inclusive === true;
  if (!schedule?.extendedSchedule && schedule?.mode === "off") return null;
  if (!schedule?.extendedSchedule && (schedule?.mode ?? "classic") === "classic" && workdays.length === 0) {
    return null;
  }

  const cursorMs = startOfCivilDayMs(afterMs, timeZone);
  for (let offset = 0; offset <= 366; offset += 1) {
    const dayMs = addCivilDaysMs(cursorMs, offset, timeZone);
    const civil = zonedCivil(dayMs, timeZone);
    const { start, end } = getShiftBounds(
      startTime, endTime,
      new Date(zonedTimeToUtcMs(civil.year, civil.month, civil.day, 12, 0, timeZone)),
      timeZone, schedule?.extendedSchedule
    );
    if (
      !isScheduledWorkdayInZone(start.getTime(), workdays, schedule, timeZone) ||
      (inclusive ? start.getTime() < afterMs || end.getTime() <= start.getTime() : start.getTime() <= afterMs)
    ) {
      continue;
    }
    const hours = schedule?.extendedSchedule && resolveScheduleDay(schedule.extendedSchedule, civilDateKey(start.getTime(), timeZone)).hours;
    return buildTimelineFromBounds(start, end, hours ? { ...options, ...hours } : options, timeZone);
  }
  return null;
}

function expandDayIsWorkday(
  shiftStart: Date,
  workdays: number[],
  schedule?: WorkScheduleConfig | null
): boolean {
  if ((schedule?.mode ?? "classic") === "off") return false;
  return isScheduledWorkday(shiftStart, workdays, schedule);
}

/**
 * Expand every calendar day in `[fromMs, throughMs]` through the shared shift
 * rules. Rest days still carry the planned segments so a makeup-day exception
 * can reuse them. Callers must not pass overtime or salary.
 *
 * Noon is the probe time so an overnight 22:00–06:00 shift keys as that
 * calendar day's start, not the previous night. `timeZone` keeps a career
 * period's civil days in that zone; omit it to use the runtime local zone.
 * Manual (`.off`) days are rest — they are not a 7-day work week.
 */
export function expandScheduleRange(params: {
  startTime: string;
  endTime: string;
  workdays: number[];
  schedule?: WorkScheduleConfig | null;
  breakStartTime?: string | null;
  breakDurationMinutes?: number;
  fromMs: number;
  throughMs: number;
  timeZone?: string | null;
}): ScheduleDayExpansion[] {
  const timeZone = params.timeZone?.trim() || (params.schedule?.extendedSchedule ? Intl.DateTimeFormat().resolvedOptions().timeZone : null);
  if (timeZone) {
    return expandScheduleRangeInZone(params, timeZone);
  }

  const from = localDay(new Date(params.fromMs));
  const through = localDay(new Date(params.throughMs));
  if (through < from) return [];

  const options: ShiftBuildOptions = {
    breakStartTime: params.breakStartTime ?? null,
    breakDurationMinutes: params.breakDurationMinutes ?? 0,
  };
  const days: ScheduleDayExpansion[] = [];
  for (let day = new Date(from); day <= through; day = addCalendarDays(day, 1)) {
    const noon = new Date(day);
    noon.setHours(12, 0, 0, 0);
    const timeline = buildShiftTimeline(
      params.startTime,
      params.endTime,
      noon,
      options
    );
    const shiftAnchorStartAtMs = getShiftStartAtMs(timeline);
    const shiftStart = new Date(shiftAnchorStartAtMs);
    days.push({
      dayKey: localDayKey(shiftStart),
      shiftAnchorStartAtMs,
      isWorkday: expandDayIsWorkday(
        shiftStart,
        params.workdays,
        params.schedule
      ),
      segments: timeline.segments,
    });
  }
  return days;
}

function expandScheduleRangeInZone(
  params: {
    startTime: string;
    endTime: string;
    workdays: number[];
    schedule?: WorkScheduleConfig | null;
    breakStartTime?: string | null;
    breakDurationMinutes?: number;
    fromMs: number;
    throughMs: number;
  },
  timeZone: string
): ScheduleDayExpansion[] {
  const fromCivil = zonedCivil(params.fromMs, timeZone);
  const throughCivil = zonedCivil(params.throughMs, timeZone);
  if (compareCivil(throughCivil, fromCivil) < 0) return [];

  const days: ScheduleDayExpansion[] = [];

  for (
    let civil = { year: fromCivil.year, month: fromCivil.month, day: fromCivil.day };
    compareCivil(civil, throughCivil) <= 0;
    civil = addZonedCivilDays(civil.year, civil.month, civil.day, 1)
  ) {
    const key = `${civil.year}-${String(civil.month).padStart(2, "0")}-${String(civil.day).padStart(2, "0")}`;
    const hours = params.schedule?.extendedSchedule && resolveScheduleDay(params.schedule.extendedSchedule, key).hours;
    const startClock = parseClock(hours ? hours.startTime : params.startTime);
    const endClock = parseClock(hours ? hours.endTime : params.endTime);
    const breakStartTime = hours ? hours.breakStartTime : params.breakStartTime;
    const breakClock = breakStartTime ? parseClock(breakStartTime) : null;
    const breakDurationMs = Math.floor(hours ? hours.breakDurationMinutes : params.breakDurationMinutes ?? 0) * 60_000;
    const startAtMs = zonedTimeToUtcMs(
      civil.year,
      civil.month,
      civil.day,
      startClock.hour,
      startClock.minute,
      timeZone
    );
    let endAtMs = zonedTimeToUtcMs(
      civil.year,
      civil.month,
      civil.day,
      endClock.hour,
      endClock.minute,
      timeZone
    );
    if (endAtMs <= startAtMs) {
      const startMinutes = startClock.hour * 60 + startClock.minute;
      const endMinutes = endClock.hour * 60 + endClock.minute;
      if (endMinutes > startMinutes) {
        endAtMs = startAtMs;
      } else {
        const next = addZonedCivilDays(civil.year, civil.month, civil.day, 1);
        endAtMs = zonedTimeToUtcMs(
          next.year,
          next.month,
          next.day,
          endClock.hour,
          endClock.minute,
          timeZone
        );
      }
    }

    let segments: ShiftSegment[] = [{ startAtMs, endAtMs }];
    if (breakClock && breakDurationMs > 0) {
      let breakStartAtMs = zonedTimeToUtcMs(
        civil.year,
        civil.month,
        civil.day,
        breakClock.hour,
        breakClock.minute,
        timeZone
      );
      if (breakStartAtMs < startAtMs) {
        const next = addZonedCivilDays(civil.year, civil.month, civil.day, 1);
        breakStartAtMs = zonedTimeToUtcMs(
          next.year,
          next.month,
          next.day,
          breakClock.hour,
          breakClock.minute,
          timeZone
        );
      }
      const breakEndAtMs = breakStartAtMs + breakDurationMs;
      if (breakStartAtMs > startAtMs && breakEndAtMs < endAtMs) {
        segments = [
          { startAtMs, endAtMs: breakStartAtMs },
          { startAtMs: breakEndAtMs, endAtMs },
        ];
      }
    }

    days.push({
      dayKey: zonedDayKey(startAtMs, timeZone),
      shiftAnchorStartAtMs: startAtMs,
      isWorkday: isScheduledWorkdayInZone(
        startAtMs,
        params.workdays,
        params.schedule,
        timeZone
      ),
      segments,
    });
  }
  return days;
}

/** YYYY-MM-DD in the schedule's civil zone, never parsed as UTC by the UI. */
export function civilDateKey(ms: number, timeZone?: string | null): string {
  return timeZone ? zonedDayKey(ms, timeZone) : localDayKey(new Date(ms));
}

export function civilDateAtMs(key: string, timeZone?: string | null, time = "00:00"): number {
  const [year, month, day] = key.split("-").map(Number);
  const { hour, minute } = parseClock(time);
  return zonedTimeToUtcMs(year, month, day, hour, minute, timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone);
}

function extendedShiftBounds(startTime: string, endTime: string, nowMs: number, timeZone: string | null | undefined, plan: ExtendedSchedulePlan): ShiftBounds {
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = zonedCivil(nowMs, zone);
  const clocks = (civil: { year: number; month: number; day: number }) => {
    const key = `${civil.year}-${String(civil.month).padStart(2, "0")}-${String(civil.day).padStart(2, "0")}`;
    const hours = resolveScheduleDay(plan, key).hours;
    return { start: parseClock(hours?.startTime ?? startTime), end: parseClock(hours?.endTime ?? endTime) };
  };
  const instant = (civil: { year: number; month: number; day: number }, clock: { hour: number; minute: number }) => zonedTimeToUtcMs(civil.year, civil.month, civil.day, clock.hour, clock.minute, zone);
  const yesterday = addZonedCivilDays(today.year, today.month, today.day, -1);
  const previous = clocks(yesterday);
  const overnight = previous.end.hour * 60 + previous.end.minute <= previous.start.hour * 60 + previous.start.minute;
  if (overnight && nowMs >= instant(yesterday, previous.start) && nowMs < instant(today, previous.end)) {
    return { start: new Date(instant(yesterday, previous.start)), end: new Date(instant(today, previous.end)) };
  }
  const current = clocks(today);
  let start = instant(today, current.start);
  let end = instant(today, current.end);
  if (end <= start) {
    // An overnight day: the window runs from today's start to tomorrow's end.
    // Last night's overnight shift, if there was one, was already returned by
    // the `overnight` check above; falling back to yesterday's clocks here
    // would build a window out of a day shift's start and an unrelated end.
    if (current.end.hour * 60 + current.end.minute > current.start.hour * 60 + current.start.minute) end = start;
    else end = instant(addZonedCivilDays(today.year, today.month, today.day, 1), current.end);
  }
  return { start: new Date(start), end: new Date(end) };
}
