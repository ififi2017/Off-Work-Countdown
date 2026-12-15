import { describe, expect, it } from "vitest";
import { summarizeWeek, weekDayKeys, type WeekSummaryDay } from "./summary";

const hour = 3_600_000;
const minute = 60_000;
// 2026-12-14 is a Monday. UTC keeps the arithmetic readable.
const dayStart = (offset: number) => Date.UTC(2026, 11, 14 + offset);
const key = (offset: number) => new Date(dayStart(offset)).toISOString().slice(0, 10);
// 09:00–18:00 with lunch 12:00–13:00: 8 effective hours.
const plan = (offset: number) => [
  { startAtMs: dayStart(offset) + 9 * hour, endAtMs: dayStart(offset) + 12 * hour },
  { startAtMs: dayStart(offset) + 13 * hour, endAtMs: dayStart(offset) + 18 * hour },
];

function workday(offset: number, extra: Partial<WeekSummaryDay> = {}): WeekSummaryDay {
  return {
    dayKey: key(offset),
    scheduledSegments: plan(offset),
    actualKind: null,
    resolvedSegments: plan(offset),
    overtimeSegments: [],
    observations: [],
    isActiveAnchor: false,
    ...extra,
  };
}

function restDay(offset: number, extra: Partial<WeekSummaryDay> = {}): WeekSummaryDay {
  return { ...workday(offset), scheduledSegments: [], resolvedSegments: [], ...extra };
}

/** A past day worked as planned, with optional overtime after 18:00. */
function done(offset: number, overtimeMinutes = 0, extra: Partial<WeekSummaryDay> = {}): WeekSummaryDay {
  const end = dayStart(offset) + 18 * hour;
  return workday(offset, {
    actualKind: "scheduled",
    overtimeSegments: overtimeMinutes > 0 ? [{ startAtMs: end, endAtMs: end + overtimeMinutes * minute }] : [],
    ...extra,
  });
}

function week(days: (offset: number) => WeekSummaryDay | undefined): WeekSummaryDay[] {
  return Array.from({ length: 7 }, (_, offset) => days(offset) ?? (offset < 5 ? workday(offset) : restDay(offset)));
}

describe("weekDayKeys", () => {
  it("starts the week on the calendar's first weekday", () => {
    expect(weekDayKeys("2026-12-16", 1)).toEqual([
      "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20",
    ]);
    expect(weekDayKeys("2026-12-16", 0)[0]).toBe("2026-12-13");
    expect(weekDayKeys("2026-12-16", 6)[0]).toBe("2026-12-12");
    expect(weekDayKeys("2026-12-14", 1)[0]).toBe("2026-12-14");
    expect(weekDayKeys("2026-12-13", 1)[0]).toBe("2026-12-07");
  });

  it("crosses months and years, leap days included", () => {
    expect(weekDayKeys("2027-01-01", 1)).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(weekDayKeys("2028-02-29", 0)[6]).toBe("2028-03-04");
  });

  it("gives nothing for an invalid date or weekday", () => {
    expect(weekDayKeys("2026-02-30", 1)).toEqual([]);
    expect(weekDayKeys("2026-9-1", 1)).toEqual([]);
    expect(weekDayKeys("2026-12-16", 7)).toEqual([]);
    expect(weekDayKeys("2026-12-16", -1)).toEqual([]);
    expect(weekDayKeys("2026-12-16", 1.5)).toEqual([]);
  });
});

describe("summarizeWeek", () => {
  it("has no result yet on Monday morning: the plan and today's share only", () => {
    const asOfMs = dayStart(0) + 10 * hour + 5 * minute;
    const summary = summarizeWeek({
      days: week((offset) => offset === 0
        ? workday(0, { actualKind: "observed", isActiveAnchor: true, observations: [{ kind: "started", occurredAtMs: dayStart(0) + 9 * hour }] })
        : undefined),
      asOfMs,
    });
    expect(summary.scheduledMs).toBe(40 * hour);
    expect(summary.scheduledDays).toBe(5);
    expect(summary.actualMs).toBe(65 * minute);
    expect(summary.overtimeMs).toBe(0);
    expect(summary.overflowMs).toBe(0);
    expect(summary.settledDays).toBe(0);
    expect(summary.onTimeDays).toBe(0);
    expect(summary.overtimeDays).toBe(0);
  });

  it("counts only days that are over: on time and overtime", () => {
    // Monday 42 minutes of overtime, Tuesday as planned, Wednesday running.
    const asOfMs = dayStart(2) + 14 * hour;
    const summary = summarizeWeek({
      days: week((offset) => {
        if (offset === 0) return done(0, 42);
        if (offset === 1) return done(1);
        if (offset === 2) return workday(2, { actualKind: "scheduled", isActiveAnchor: true });
        return undefined;
      }),
      asOfMs,
    });
    expect(summary.actualMs).toBe(8 * hour + 42 * minute + 8 * hour + 4 * hour);
    expect(summary.overtimeMs).toBe(42 * minute);
    expect(summary.overflowMs).toBe(0);
    expect(summary.settledDays).toBe(2);
    expect(summary.onTimeDays).toBe(1);
    expect(summary.overtimeDays).toBe(1);
  });

  it("overflows the cup once the week's work passes its plan", () => {
    const asOfMs = dayStart(5) + 9 * hour;
    const minutes = [90, 102, 0, 90, 102];
    const summary = summarizeWeek({
      days: week((offset) => (offset < 5 ? done(offset, minutes[offset]) : undefined)),
      asOfMs,
    });
    expect(summary.scheduledMs).toBe(40 * hour);
    expect(summary.overtimeMs).toBe(384 * minute);
    expect(summary.actualMs).toBe(40 * hour + 384 * minute);
    expect(summary.overflowMs).toBe(384 * minute);
    expect(summary.onTimeDays).toBe(1);
    expect(summary.overtimeDays).toBe(4);
    expect(summary.settledDays).toBe(5);
  });

  it("reads the actual end: a recorded late stop without overtime is neither", () => {
    const asOfMs = dayStart(3) + 9 * hour;
    const stops = (offset: number, stopAt: number): WeekSummaryDay => workday(offset, {
      actualKind: "observed",
      observations: [
        { kind: "started", occurredAtMs: dayStart(offset) + 9 * hour },
        { kind: "stopped", occurredAtMs: dayStart(offset) + stopAt },
      ],
    });
    const summary = summarizeWeek({
      days: week((offset) => {
        if (offset === 0) return stops(0, 17 * hour + 30 * minute); // left early
        if (offset === 1) return stops(1, 18 * hour); // to the minute
        if (offset === 2) return stops(2, 18 * hour + 20 * minute); // late, undeclared
        return undefined;
      }),
      asOfMs,
    });
    expect(summary.settledDays).toBe(3);
    expect(summary.onTimeDays).toBe(2);
    expect(summary.overtimeDays).toBe(0);
    expect(summary.actualMs).toBe(7.5 * hour + 8 * hour + 8 * hour);
  });

  it("uses corrected hours as the actual end", () => {
    const asOfMs = dayStart(1) + 9 * hour;
    const corrected = workday(0, {
      actualKind: "corrected",
      resolvedSegments: [{ startAtMs: dayStart(0) + 8 * hour, endAtMs: dayStart(0) + 17 * hour }],
    });
    const summary = summarizeWeek({ days: week((offset) => (offset === 0 ? corrected : undefined)), asOfMs });
    expect(summary.onTimeDays).toBe(1);
    expect(summary.actualMs).toBe(9 * hour);
  });

  it("leaves days off out of the plan; overtime on one still counts", () => {
    const asOfMs = dayStart(6) + 9 * hour;
    const saturday = restDay(5, {
      actualKind: "scheduled",
      overtimeSegments: [{ startAtMs: dayStart(5) + 10 * hour, endAtMs: dayStart(5) + 13 * hour }],
    });
    const leave = restDay(2, { actualKind: "scheduled" });
    const summary = summarizeWeek({
      days: week((offset) => {
        if (offset === 2) return leave;
        if (offset === 5) return saturday;
        if (offset < 5) return done(offset);
        return undefined;
      }),
      asOfMs,
    });
    expect(summary.scheduledMs).toBe(32 * hour);
    expect(summary.scheduledDays).toBe(4);
    expect(summary.overtimeMs).toBe(3 * hour);
    expect(summary.actualMs).toBe(35 * hour);
    expect(summary.overflowMs).toBe(3 * hour);
    expect(summary.onTimeDays).toBe(4);
    expect(summary.overtimeDays).toBe(1);
    expect(summary.settledDays).toBe(5);
  });

  it("follows counted overtime hours", () => {
    const asOfMs = dayStart(1) + 9 * hour;
    const summary = summarizeWeek({
      days: week((offset) => (offset === 0 ? done(0, 120, { overtimeCountedMs: 30 * minute }) : undefined)),
      asOfMs,
    });
    expect(summary.overtimeMs).toBe(30 * minute);
    expect(summary.actualMs).toBe(8 * hour + 30 * minute);
    expect(summary.overtimeDays).toBe(1);
  });

  it("waits for a day's overtime to end before counting it", () => {
    const asOfMs = dayStart(0) + 19 * hour;
    const summary = summarizeWeek({ days: week((offset) => (offset === 0 ? done(0, 120) : undefined)), asOfMs });
    expect(summary.overtimeMs).toBe(hour);
    expect(summary.settledDays).toBe(0);
  });

  it("is empty without days", () => {
    expect(summarizeWeek({ days: [], asOfMs: 0 })).toEqual({
      scheduledMs: 0, scheduledDays: 0, actualMs: 0, overtimeMs: 0, overflowMs: 0,
      settledDays: 0, onTimeDays: 0, overtimeDays: 0,
    });
  });
});
