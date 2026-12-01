import { describe, it, expect } from "vitest";
import type { ShiftTimeline } from "./countdown";
import {
  atTime,
  buildShiftTimeline,
  calculateTimelineProgress,
  calculateTimelinePayRatio,
  isOvertimePayMultiplier,
  overtimeDayKind,
  resolveOvertimePayMultiplier,
  getShiftBounds,
  calculateProgress,
  getShiftDurationMs,
  getPlannedShiftDurationMs,
  getShiftElapsedMs,
  getShiftRemainingMs,
  getActiveBreakEndAtMs,
  endActiveBreakEarly,
  isValidShiftTimeline,
  extendShiftWithOvertime,
  findNextShiftTimeline,
  findEndedShiftOnEndCalendarDay,
  getShiftStartAtMs,
  getShiftEndAtMs,
  resolveOvertimeEndAtMs,
  suggestOvertimeEndAtMs,
  getDailySalary,
  getBreakEndedEarlyDailySalary,
  resolveMonthlyDivisor,
  normalizeOvertimePayMultiplier,
  overtimeElapsedMs,
  overtimeRateComparison,
  getMonthlySalaryEquivalent,
  getShiftLengthHours,
  DEFAULT_MONTHLY_WORKING_DAYS,
  DEFAULT_WORKDAYS,
  parseWorkdays,
  serializeWorkdays,
  isWorkday,
  isScheduledWorkday,
  findNextRestDate,
  expandScheduleRange,
  startOfCivilDayMs,
} from "./countdown";
import { presets, getPreset, presetSlugs } from "./presets";

// Fixed reference date to keep tests deterministic
const day = (h: number, m = 0) => {
  const d = new Date(2026, 6, 3); // 2026-07-03 local time
  d.setHours(h, m, 0, 0);
  return d;
};

describe("atTime", () => {
  it("builds a date at the given HH:mm on the same day", () => {
    const d = atTime(day(15, 30), "09:05");
    expect(d.getHours()).toBe(9);
    expect(d.getMinutes()).toBe(5);
    expect(d.getDate()).toBe(3);
  });
});

describe("getShiftBounds", () => {
  it("keeps a normal day shift on the same day", () => {
    const { start, end } = getShiftBounds("09:00", "18:00", day(12));
    expect(start.getHours()).toBe(9);
    expect(end.getHours()).toBe(18);
    expect(start.getDate()).toBe(3);
    expect(end.getDate()).toBe(3);
  });

  it("extends an overnight shift's end into the next day (before midnight)", () => {
    const { start, end } = getShiftBounds("22:00", "06:00", day(23));
    expect(start.getDate()).toBe(3);
    expect(end.getDate()).toBe(4);
  });

  it("anchors an overnight shift's start to the previous day (after midnight)", () => {
    const { start, end } = getShiftBounds("22:00", "06:00", day(1));
    expect(start.getDate()).toBe(2); // started yesterday
    expect(end.getDate()).toBe(3);
    expect(start <= day(1)).toBe(true);
  });

  it("treats off-hours in an overnight schedule as the upcoming shift", () => {
    const { start, end } = getShiftBounds("22:00", "06:00", day(12));
    expect(start.getDate()).toBe(3);
    expect(end.getDate()).toBe(4);
    expect(start > day(12)).toBe(true); // start still in the future
  });
});

describe("calculateProgress", () => {
  it("is 50% at the midpoint of a day shift", () => {
    expect(calculateProgress("09:00", "17:00", day(13))).toBeCloseTo(50);
  });

  it("is 0% at shift start and 100% at shift end", () => {
    expect(calculateProgress("09:00", "17:00", day(9))).toBe(0);
    expect(calculateProgress("09:00", "17:00", day(17))).toBe(100);
  });

  it("clamps to 100 after the shift ends", () => {
    expect(calculateProgress("09:00", "17:00", day(20))).toBe(100);
  });

  it("handles overnight shifts after midnight", () => {
    // 22:00–06:00 shift, at 02:00 → 4h of 8h done
    expect(calculateProgress("22:00", "06:00", day(2))).toBeCloseTo(50);
  });
});

describe("segmented shift timeline", () => {
  const hour = 60 * 60 * 1000;
  const at = (hours: number, minutes = 0) =>
    new Date(2026, 6, 3, hours, minutes).getTime();

  it("builds the existing schedule as one segment", () => {
    const shift = buildShiftTimeline("09:00", "18:00", day(12));
    expect(shift).toEqual({
      segments: [{ startAtMs: at(9), endAtMs: at(18) }],
      plannedEndAtMs: at(18),
      overtimeEndAtMs: null,
    });
    expect(getShiftDurationMs(shift)).toBe(9 * hour);
  });

  it("does not count down or accrue progress between segments", () => {
    const shift = {
      segments: [
        { startAtMs: at(9), endAtMs: at(12) },
        { startAtMs: at(13), endAtMs: at(18) },
      ],
      plannedEndAtMs: at(18),
      overtimeEndAtMs: null,
    };

    expect(isValidShiftTimeline(shift)).toBe(true);
    expect(getShiftDurationMs(shift)).toBe(8 * hour);
    expect(getShiftElapsedMs(shift, at(12, 30))).toBe(3 * hour);
    expect(getShiftElapsedMs(shift, at(13))).toBe(3 * hour);
    expect(getShiftRemainingMs(shift, at(12, 30))).toBe(5 * hour);
    expect(getShiftRemainingMs(shift, at(13))).toBe(5 * hour);
    expect(calculateTimelineProgress(shift, at(12, 30))).toBeCloseTo(37.5);
  });

  it("keeps the planned end separate from an overtime end", () => {
    const shift = {
      segments: [{ startAtMs: at(9), endAtMs: at(20) }],
      plannedEndAtMs: at(18),
      overtimeEndAtMs: at(20),
    };

    expect(isValidShiftTimeline(shift)).toBe(true);
    expect(getShiftDurationMs(shift)).toBe(11 * hour);
    expect(getPlannedShiftDurationMs(shift)).toBe(9 * hour);
    expect(calculateTimelineProgress(shift, at(18))).toBeCloseTo(100 * 9 / 11);
    expect(calculateTimelinePayRatio(shift, at(18))).toBeCloseTo(1);
    expect(calculateTimelinePayRatio(shift, at(20))).toBeCloseTo(11 / 9);
  });

  it("rejects overlapping or inconsistent snapshots", () => {
    expect(
      isValidShiftTimeline({
        segments: [
          { startAtMs: at(9), endAtMs: at(13) },
          { startAtMs: at(12), endAtMs: at(18) },
        ],
        plannedEndAtMs: at(18),
        overtimeEndAtMs: null,
      })
    ).toBe(false);
    expect(
      isValidShiftTimeline({
        segments: [{ startAtMs: at(9), endAtMs: at(17) }],
        plannedEndAtMs: at(18),
        overtimeEndAtMs: null,
      })
    ).toBe(false);
    expect(
      isValidShiftTimeline({
        segments: [
          { startAtMs: at(9), endAtMs: at(12) },
          { startAtMs: at(13), endAtMs: at(18) },
        ],
        // 原定下班点不能藏在午休缺口里；否则前端与 Rust 会对计划工时产生
        // 不同解释，薪资比例也会失真。
        plannedEndAtMs: at(12, 30),
        overtimeEndAtMs: at(18),
      })
    ).toBe(false);
  });

  it("cuts an enabled lunch break out of effective work time", () => {
    const shift = buildShiftTimeline("09:00", "18:00", day(10), {
      breakStartTime: "12:00",
      breakDurationMinutes: 60,
    });
    expect(shift.segments).toEqual([
      { startAtMs: at(9), endAtMs: at(12) },
      { startAtMs: at(13), endAtMs: at(18) },
    ]);
    expect(getShiftDurationMs(shift)).toBe(8 * hour);
    expect(getShiftRemainingMs(shift, at(12, 30))).toBe(5 * hour);
    expect(calculateTimelinePayRatio(shift, at(12, 30))).toBeCloseTo(3 / 8);
  });

  it("places an overnight lunch time on the correct calendar day", () => {
    const now = new Date(2026, 6, 3, 23, 0, 0, 0);
    const shift = buildShiftTimeline("22:00", "06:00", now, {
      breakStartTime: "02:00",
      breakDurationMinutes: 30,
    });
    expect(new Date(shift.segments[0].endAtMs).getDate()).toBe(4);
    expect(new Date(shift.segments[0].endAtMs).getHours()).toBe(2);
    expect(new Date(shift.segments[1].startAtMs).getHours()).toBe(2);
    expect(new Date(shift.segments[1].startAtMs).getMinutes()).toBe(30);
    expect(getShiftDurationMs(shift)).toBe(7.5 * hour);
  });

  it("extends only the final segment when overtime is accepted", () => {
    const base = buildShiftTimeline("09:00", "18:00", day(10), {
      breakStartTime: "12:00",
      breakDurationMinutes: 60,
    });
    const extended = extendShiftWithOvertime(base, at(20));
    expect(extended.plannedEndAtMs).toBe(at(18));
    expect(extended.overtimeEndAtMs).toBe(at(20));
    expect(extended.segments[0]).toEqual(base.segments[0]);
    expect(extended.segments[1].endAtMs).toBe(at(20));
    expect(getShiftDurationMs(extended)).toBe(10 * hour);
  });

  it("keeps the planned segment and appends one when overtime starts after a rest", () => {
    const base = buildShiftTimeline("09:00", "18:00", day(10), {
      breakStartTime: "12:00",
      breakDurationMinutes: 60,
    });
    const extended = extendShiftWithOvertime(base, at(21), at(18, 30));
    expect(extended.plannedEndAtMs).toBe(at(18));
    expect(extended.overtimeEndAtMs).toBe(at(21));
    expect(extended.segments).toHaveLength(3);
    expect(extended.segments[1]).toEqual(base.segments[1]);
    expect(extended.segments[2]).toEqual({ startAtMs: at(18, 30), endAtMs: at(21) });
    expect(isValidShiftTimeline(extended)).toBe(true);
    // 8 planned hours + 2.5 counted overtime hours; the 30 minute rest is a break.
    expect(getShiftDurationMs(extended)).toBe(10.5 * hour);
    expect(getShiftElapsedMs(extended, at(18, 15))).toBe(8 * hour);
    expect(getActiveBreakEndAtMs(extended, at(18, 15))).toBe(at(18, 30));
    expect(overtimeElapsedMs(extended, at(19, 30))).toBe(1 * hour);
    expect(calculateTimelinePayRatio(extended, at(21), 2)).toBe((8 + 2 * 2.5) / 8);
    // Plan 030: a shift on a day the plan left free is overtime from the start.
    expect(calculateTimelinePayRatio(extended, at(21), 2, 2)).toBe((2 * 8 + 2 * 2.5) / 8);
    expect(calculateTimelinePayRatio(extended, at(21), 1.5, 0)).toBe((1.5 * 2.5) / 8);
    expect(calculateTimelinePayRatio(extended, at(21), 0, 0)).toBe(0);
    expect(calculateTimelinePayRatio(extended, at(21), 2, 1)).toBe(calculateTimelinePayRatio(extended, at(21), 2));
    expect(calculateTimelinePayRatio(extended, at(21), 1, 1)).toBe(calculateTimelinePayRatio(extended, at(21)));
    expect(calculateTimelinePayRatio(extended, at(21), 1, 0.3)).toBe(calculateTimelinePayRatio(extended, at(21)));
  });

  it("ends lunch early: the next stretch starts now and the planned end stays", () => {
    const base = buildShiftTimeline("09:00", "18:00", day(10), {
      breakStartTime: "12:00",
      breakDurationMinutes: 60,
    });
    const early = endActiveBreakEarly(base, at(12, 30));
    expect(early.plannedEndAtMs).toBe(base.plannedEndAtMs);
    expect(early.segments).toEqual([
      base.segments[0],
      { startAtMs: at(12, 30), endAtMs: at(18) },
    ]);
    expect(isValidShiftTimeline(early)).toBe(true);
    expect(getShiftDurationMs(early)).toBe(8.5 * hour);
    expect(getActiveBreakEndAtMs(early, at(12, 30))).toBe(null);
    // The reshaped day still fills at the usual end.
    expect(calculateTimelinePayRatio(early, at(18))).toBe(1);
    expect(calculateTimelineProgress(early, at(18))).toBe(100);
    // Outside a break nothing changes.
    expect(endActiveBreakEarly(base, at(11))).toBe(base);
    expect(endActiveBreakEarly(base, at(13))).toBe(base);
  });

  it("pays the time won back from lunch like overtime, at the original rate", () => {
    const base = buildShiftTimeline("09:00", "18:00", day(10), {
      breakStartTime: "12:00",
      breakDurationMinutes: 60,
    });
    const early = endActiveBreakEarly(base, at(12, 30));
    const before = getPlannedShiftDurationMs(base);
    const after = getPlannedShiftDurationMs(early);
    expect([before, after]).toEqual([8 * hour, 8.5 * hour]);
    // 2,400 a day over 8 effective hours is 300 an hour; the half hour won back
    // earns 150 more.
    const daily = getBreakEndedEarlyDailySalary(2400, "daily", before, after);
    expect(daily).toBe(2550);
    expect(getBreakEndedEarlyDailySalary(2400, "monthly", before, after)).toBe(2550);
    // Nothing drops when lunch ends: 900 just before, 900 just after.
    expect(2400 * calculateTimelinePayRatio(base, at(12, 30))).toBe(900);
    expect(daily! * calculateTimelinePayRatio(early, at(12, 30))).toBeCloseTo(900, 9);
    // Each later minute earns 5, and the usual end pays the extra 150.
    expect(daily! * calculateTimelinePayRatio(early, at(12, 31))).toBeCloseTo(905, 9);
    expect(daily! * calculateTimelinePayRatio(early, at(18))).toBe(2550);
    // Overtime after it is priced at the same hourly rate.
    const overtime = extendShiftWithOvertime(early, at(19));
    const overtimeDaily = getBreakEndedEarlyDailySalary(2400, "daily", before, getPlannedShiftDurationMs(overtime));
    expect(overtimeDaily! * calculateTimelinePayRatio(overtime, at(19), 1.5)).toBeCloseTo(2550 + 1.5 * 300, 9);
    // An hourly wage already pays the extra minutes; an unchanged day keeps its pay.
    expect(getBreakEndedEarlyDailySalary(2550, "hourly", before, after)).toBe(2550);
    expect(getBreakEndedEarlyDailySalary(2400, "daily", before, before)).toBe(2400);
    expect(getBreakEndedEarlyDailySalary(null, "daily", before, after)).toBe(null);
    expect(getBreakEndedEarlyDailySalary(2400, "daily", 0, after)).toBe(2400);
  });

  it("ending a break at its first instant joins the two stretches", () => {
    const base = buildShiftTimeline("09:00", "18:00", day(10), {
      breakStartTime: "12:00",
      breakDurationMinutes: 60,
    });
    const early = endActiveBreakEarly(base, at(12));
    expect(early.segments).toEqual([{ startAtMs: at(9), endAtMs: at(18) }]);
    expect(getShiftDurationMs(early)).toBe(9 * hour);
  });

  it("stretches the last segment when the overtime start is not after the planned end", () => {
    const base = buildShiftTimeline("09:00", "18:00", day(10), {
      breakStartTime: "12:00",
      breakDurationMinutes: 60,
    });
    const plain = extendShiftWithOvertime(base, at(20));
    for (const start of [undefined, null, at(17), at(18), at(20), at(21)]) {
      expect(extendShiftWithOvertime(base, at(20), start)).toEqual(plain);
    }
  });

  it("suggests a future quarter-hour when overtime is added after work", () => {
    const shift = buildShiftTimeline("09:00", "18:00", day(12));
    expect(new Date(suggestOvertimeEndAtMs(shift, at(23, 52))).getHours()).toBe(1);
    expect(new Date(suggestOvertimeEndAtMs(shift, at(23, 52))).getMinutes()).toBe(0);
    expect(new Date(suggestOvertimeEndAtMs(shift, at(23, 52))).getDate()).toBe(4);
    expect(resolveOvertimeEndAtMs(shift, "01:00", at(23, 52))).toBe(
      new Date(2026, 6, 4, 1, 0).getTime()
    );
  });

  it("replaces an expired overtime end with a new future suggestion", () => {
    const base = buildShiftTimeline("09:00", "18:00", day(12));
    const extended = extendShiftWithOvertime(base, at(20));
    expect(suggestOvertimeEndAtMs(extended, at(19))).toBe(at(20));
    expect(suggestOvertimeEndAtMs(extended, at(20, 30))).toBe(at(21, 30));
  });

  it("rejects an overtime clock that already passed instead of adding 24 hours", () => {
    const shift = buildShiftTimeline("09:00", "18:00", day(12));
    expect(resolveOvertimeEndAtMs(shift, "18:00", at(18, 10))).toBeNull();
    expect(resolveOvertimeEndAtMs(shift, "18:30", at(19))).toBeNull();
  });

  it("requires overtime to end strictly after the planned shift", () => {
    const shift = buildShiftTimeline("09:00", "18:00", day(12));
    expect(resolveOvertimeEndAtMs(shift, "18:00", at(17))).toBeNull();
    expect(resolveOvertimeEndAtMs(shift, "18:30", at(17))).toBe(at(18, 30));
  });

  it("finds the next configured workday without moving schedule rules to Rust", () => {
    const fridayAfterWork = new Date(2026, 6, 3, 19, 0, 0, 0);
    const next = findNextShiftTimeline({
      startTime: "09:00",
      endTime: "18:00",
      workdays: DEFAULT_WORKDAYS,
      afterMs: fridayAfterWork.getTime(),
      options: { breakStartTime: "12:00", breakDurationMinutes: 60 },
    });
    expect(next).not.toBeNull();
    const start = new Date(next!.segments[0].startAtMs);
    expect(start.getDay()).toBe(1);
    expect(start.getDate()).toBe(6);
    expect(next!.segments).toHaveLength(2);
  });

  it("returns no next shift when every workday is disabled", () => {
    expect(
      findNextShiftTimeline({
        startTime: "09:00",
        endTime: "18:00",
        workdays: [],
        afterMs: day(19).getTime(),
      })
    ).toBeNull();
  });

  it("supports alternating single/double weekends from a reference week", () => {
    const referenceMonday = new Date(2026, 5, 29).getTime();
    const schedule = {
      mode: "alternating" as const,
      referenceWeekStartMs: referenceMonday,
      referenceWeekType: "single" as const,
      singleWeekendWorkday: 6 as const,
    };
    expect(isScheduledWorkday(new Date(2026, 6, 4), [], schedule)).toBe(true);
    expect(isScheduledWorkday(new Date(2026, 6, 5), [], schedule)).toBe(false);
    expect(isScheduledWorkday(new Date(2026, 6, 11), [], schedule)).toBe(false);
  });

  it("supports calendar-safe work/rest rotations and finds the next rest day", () => {
    const schedule = {
      mode: "rotation" as const,
      rotationAnchorMs: new Date(2026, 6, 1).getTime(),
      rotationWorkDays: 2,
      rotationRestDays: 2,
    };
    expect(isScheduledWorkday(new Date(2026, 6, 1), [], schedule)).toBe(true);
    expect(isScheduledWorkday(new Date(2026, 6, 2), [], schedule)).toBe(true);
    expect(isScheduledWorkday(new Date(2026, 6, 3), [], schedule)).toBe(false);
    expect(findNextRestDate({
      afterMs: new Date(2026, 6, 1, 12).getTime(),
      workdays: [],
      schedule,
    })?.getDate()).toBe(3);
  });

  it("turns off schedule gating and automatic next-shift projection", () => {
    expect(isScheduledWorkday(new Date(2026, 6, 5), [], { mode: "off" })).toBe(true);
    expect(findNextShiftTimeline({
      startTime: "09:00",
      endTime: "18:00",
      workdays: DEFAULT_WORKDAYS,
      afterMs: day(19).getTime(),
      schedule: { mode: "off" },
    })).toBeNull();
  });
});

describe("scheduled-month divisor", () => {
  it("replaces the fixed days only when it is at least one", () => {
    expect(getDailySalary("22000", "monthly", 22, 0, 20)).toBe(1100);
    // Hourly: the rate times the day's planned effective hours, no bonus.
    expect(getDailySalary("300", "hourly", 22, 2, null, 8 * 3_600_000)).toBe(2400);
    expect(getDailySalary("300", "hourly", 22, 0, null, 7.5 * 3_600_000)).toBe(2250);
    expect(getDailySalary("300", "hourly")).toBe(null);
    expect(getDailySalary("300", "hourly", 22, 0, null, 0)).toBe(null);
    expect(getMonthlySalaryEquivalent("300", "hourly", 22, 0, null, 8 * 3_600_000)).toBe(52800);
    expect(getDailySalary("22000", "monthly", 22, 0, 0)).toBe(1000);
    expect(getDailySalary("22000", "monthly", 0, 0, 20)).toBe(1100);
    expect(getDailySalary("500", "daily", 22, 0, 20)).toBe(500);
    expect(getDailySalary("abc", "monthly", 22, 0, 20)).toBeNull();
  });

  it("resolves the divisor and the nominal monthly equivalent", () => {
    expect(resolveMonthlyDivisor(21.75, "scheduledMonth", 19)).toBe(19);
    expect(resolveMonthlyDivisor(21.75, "scheduledMonth", 0)).toBe(21.75);
    expect(resolveMonthlyDivisor(21.75, "fixed", 19)).toBe(21.75);
    expect(getMonthlySalaryEquivalent("12000", "monthly", 0, 3, "scheduledMonth")).toBe(15000);
    expect(getMonthlySalaryEquivalent("12000", "monthly", 0, 3)).toBeNull();
  });
});

describe("getDailySalary", () => {
  it("returns the amount as-is for daily salaries", () => {
    expect(getDailySalary("500", "daily")).toBe(500);
  });

  it("divides monthly salaries by the working-day count", () => {
    expect(getDailySalary("10000", "monthly", 20)).toBeCloseTo(500);
  });

  it("uses the default working days when none is given", () => {
    expect(getDailySalary("21750", "monthly")).toBeCloseTo(
      21750 / DEFAULT_MONTHLY_WORKING_DAYS
    );
  });

  it("returns null for empty or invalid input", () => {
    expect(getDailySalary("", "monthly")).toBeNull();
    expect(getDailySalary("abc", "daily")).toBeNull();
    expect(getDailySalary("500oops", "daily")).toBeNull();
    expect(getDailySalary("-1", "daily")).toBeNull();
    expect(getDailySalary("Infinity", "daily")).toBeNull();
    expect(getDailySalary("10000", "monthly", 0)).toBeNull();
    expect(getDailySalary("10000", "monthly", 32)).toBeNull();
  });

  it("allows a zero salary without treating it as missing", () => {
    expect(getDailySalary("0", "daily")).toBe(0);
  });

  it("rejects overflow from recovered salary settings without truncating the amount", () => {
    expect(getDailySalary("1e308", "daily")).toBe(1e308);
    expect(getDailySalary("1e308", "daily", 22, 36)).toBeNull();
    expect(getDailySalary("1e308", "monthly", 0.1)).toBeNull();
    expect(getDailySalary("1e309", "monthly")).toBeNull();
  });

  it("annualizes bonus months for both monthly and daily salaries", () => {
    expect(getDailySalary("10000", "monthly", 20, 2)).toBeCloseTo(
      (10000 / 20) * (14 / 12)
    );
    expect(getDailySalary("500", "daily", 20, 2)).toBeCloseTo(
      500 * (14 / 12)
    );
  });

  it("accepts manually entered bonuses above twelve months", () => {
    expect(getDailySalary("10000", "monthly", 20, -1)).toBeNull();
    expect(getDailySalary("10000", "monthly", 20, 25)).toBeCloseTo(
      (10000 / 20) * (37 / 12)
    );
  });
});

describe("getMonthlySalaryEquivalent", () => {
  it("rejects an overflowing monthly equivalent", () => {
    expect(getMonthlySalaryEquivalent("1e308", "daily", 22)).toBeNull();
  });

  it("converts daily pay with the same working-day and bonus settings", () => {
    expect(getMonthlySalaryEquivalent("500", "daily", 20, 2)).toBeCloseTo(
      500 * 20 * (1 + 2 / 12)
    );
  });

  it("keeps monthly pay while applying the configured annual bonus", () => {
    expect(getMonthlySalaryEquivalent("10000", "monthly", 20, 2)).toBeCloseTo(
      10000 * (1 + 2 / 12)
    );
  });
});

describe("getShiftLengthHours", () => {
  it("measures a same-day shift", () => {
    expect(getShiftLengthHours("09:00", "18:00")).toBe(9);
    expect(getShiftLengthHours("09:00", "17:30")).toBe(8.5);
  });

  it("carries an overnight shift into the next day", () => {
    expect(getShiftLengthHours("22:00", "06:00")).toBe(8);
    expect(getShiftLengthHours("23:30", "07:15")).toBe(7.75);
  });

  it("treats an identical start and end as a full 24 hours", () => {
    expect(getShiftLengthHours("09:00", "09:00")).toBe(24);
  });
});

describe("presets", () => {
  it("exposes unique slugs that are URL-safe", () => {
    expect(new Set(presetSlugs).size).toBe(presetSlugs.length);
    for (const slug of presetSlugs) {
      expect(slug).toMatch(/^[a-z0-9-]+$/);
      expect(encodeURIComponent(slug)).toBe(slug);
    }
  });

  it("derives the documented daily and weekly hours", () => {
    const hours = (slug: string) => {
      const p = getPreset(slug)!;
      const perDay = getShiftLengthHours(p.shift.start, p.shift.end);
      return { perDay, perWeek: perDay * p.daysPerWeek };
    };
    expect(hours("996")).toEqual({ perDay: 12, perWeek: 72 });
    expect(hours("9-to-5")).toEqual({ perDay: 8, perWeek: 40 });
    expect(hours("9-to-6")).toEqual({ perDay: 9, perWeek: 45 });
    expect(hours("night-shift")).toEqual({ perDay: 8, perWeek: 40 });
  });

  it("returns undefined for an unknown slug rather than a default", () => {
    expect(getPreset("nope")).toBeUndefined();
  });

  it("every preset has a valid shift", () => {
    for (const p of presets) {
      expect(p.shift.start).toMatch(/^\d{2}:\d{2}$/);
      expect(p.shift.end).toMatch(/^\d{2}:\d{2}$/);
      expect(p.daysPerWeek).toBeGreaterThan(0);
      expect(p.daysPerWeek).toBeLessThanOrEqual(7);
    }
  });
});

describe("workdays", () => {
  it("round-trips through storage, sorted and de-duplicated", () => {
    expect(serializeWorkdays([5, 1, 1, 3])).toBe("1,3,5");
    expect(parseWorkdays("1,3,5")).toEqual([1, 3, 5]);
  });

  it("falls back to Mon-Fri only when nothing was ever stored", () => {
    expect(parseWorkdays(null)).toEqual(DEFAULT_WORKDAYS);
    expect(parseWorkdays(undefined)).toEqual(DEFAULT_WORKDAYS);
  });

  it("treats an empty string as 'no workdays', not as unset", () => {
    // 这两者必须区分：用户主动清空所有工作日是合法状态，不该被当成没设过
    expect(parseWorkdays("")).toEqual([]);
    expect(serializeWorkdays([])).toBe("");
  });

  it("discards out-of-range and malformed entries", () => {
    expect(parseWorkdays("1,7,-1,abc,3")).toEqual([1, 3]);
    expect(serializeWorkdays([1, 9, -2, 6])).toBe("1,6");
  });

  it("judges an overnight shift by the day it started, not by 'today'", () => {
    // 2026-07-03 是周五。22:00 开始、次日 06:00 结束的夜班，
    // 在周六凌晨两点查看时仍应算作周五那一班。
    const saturdayEarly = new Date(2026, 6, 4, 2, 0, 0, 0);
    const { start } = getShiftBounds("22:00", "06:00", saturdayEarly);
    expect(start.getDay()).toBe(5); // 周五
    expect(isWorkday(start, DEFAULT_WORKDAYS)).toBe(true);

    // 而周六晚上开始的那一班属于周六，默认设置下不是工作日
    const saturdayNight = new Date(2026, 6, 4, 23, 0, 0, 0);
    const later = getShiftBounds("22:00", "06:00", saturdayNight);
    expect(later.start.getDay()).toBe(6);
    expect(isWorkday(later.start, DEFAULT_WORKDAYS)).toBe(false);
  });

  it("respects a custom workday set", () => {
    const sunday = new Date(2026, 6, 5, 10, 0, 0, 0); // 2026-07-05 周日
    expect(isWorkday(sunday, DEFAULT_WORKDAYS)).toBe(false);
    expect(isWorkday(sunday, [0, 6])).toBe(true);
  });
});

describe("findEndedShiftOnEndCalendarDay", () => {
  const overnight = {
    startTime: "22:00",
    endTime: "06:00",
    workdays: DEFAULT_WORKDAYS,
  };

  it("keeps Friday night's overnight shift on Saturday after 06:00", () => {
    // 2026-07-03 周五 22:00 – 2026-07-04 周六 06:00
    const saturdayMorning = new Date(2026, 6, 4, 6, 30);
    const ended = findEndedShiftOnEndCalendarDay({
      ...overnight,
      nowMs: saturdayMorning.getTime(),
    });
    expect(ended).not.toBeNull();
    expect(new Date(getShiftStartAtMs(ended!)).getDay()).toBe(5);
    expect(new Date(getShiftEndAtMs(ended!)).getDate()).toBe(4);
    expect(getShiftRemainingMs(ended!, saturdayMorning.getTime())).toBe(0);
  });

  it("does not invent a settlement window on Sunday", () => {
    const sundayMorning = new Date(2026, 6, 5, 0, 30);
    expect(
      findEndedShiftOnEndCalendarDay({
        ...overnight,
        nowMs: sundayMorning.getTime(),
      })
    ).toBeNull();
  });

  it("returns the still-running overnight rather than a later dummy window", () => {
    const saturdayBeforeEnd = new Date(2026, 6, 4, 5, 0);
    const ended = findEndedShiftOnEndCalendarDay({
      ...overnight,
      nowMs: saturdayBeforeEnd.getTime(),
    });
    expect(ended).not.toBeNull();
    expect(new Date(getShiftStartAtMs(ended!)).getDay()).toBe(5);
    expect(getShiftRemainingMs(ended!, saturdayBeforeEnd.getTime())).toBeGreaterThan(0);
  });

  it("keeps a day shift that overtime'd past midnight until the next live window", () => {
    const mondayStart = new Date(2026, 6, 6, 9, 0);
    const overtimeEnd = new Date(2026, 6, 7, 1, 0);
    const stillRunning = new Date(2026, 6, 7, 0, 30);
    const afterOvertime = new Date(2026, 6, 7, 1, 30);
    const nextShiftOpen = new Date(2026, 6, 7, 9, 30);
    const dayShift = {
      startTime: "09:00",
      endTime: "17:00",
      workdays: DEFAULT_WORKDAYS,
      options: { overtimeEndAtMs: overtimeEnd.getTime() },
    };

    const during = findEndedShiftOnEndCalendarDay({
      ...dayShift,
      nowMs: stillRunning.getTime(),
    });
    expect(during).not.toBeNull();
    expect(getShiftStartAtMs(during!)).toBe(mondayStart.getTime());
    expect(getShiftEndAtMs(during!)).toBe(overtimeEnd.getTime());
    expect(getShiftRemainingMs(during!, stillRunning.getTime())).toBeGreaterThan(0);

    const settled = findEndedShiftOnEndCalendarDay({
      ...dayShift,
      nowMs: afterOvertime.getTime(),
    });
    expect(settled).not.toBeNull();
    expect(getShiftStartAtMs(settled!)).toBe(mondayStart.getTime());
    expect(getShiftRemainingMs(settled!, afterOvertime.getTime())).toBe(0);

    const nextLive = findEndedShiftOnEndCalendarDay({
      ...dayShift,
      nowMs: nextShiftOpen.getTime(),
    });
    expect(nextLive).not.toBeNull();
    expect(new Date(getShiftStartAtMs(nextLive!)).getDay()).toBe(2);
  });

  it("keeps overnight overtime that crosses a second midnight", () => {
    const fridayStart = new Date(2026, 6, 3, 22, 0);
    const overtimeEnd = new Date(2026, 6, 5, 1, 0);
    const sundayMorning = new Date(2026, 6, 5, 1, 30);
    const ended = findEndedShiftOnEndCalendarDay({
      ...overnight,
      nowMs: sundayMorning.getTime(),
      options: { overtimeEndAtMs: overtimeEnd.getTime() },
    });
    expect(ended).not.toBeNull();
    expect(getShiftStartAtMs(ended!)).toBe(fridayStart.getTime());
    expect(getShiftEndAtMs(ended!)).toBe(overtimeEnd.getTime());
    expect(getShiftRemainingMs(ended!, sundayMorning.getTime())).toBe(0);
  });

  it("keeps a forced rest-day overnight on settlement after 06:00", () => {
    const sundayMorning = new Date(2026, 6, 5, 6, 30);
    const saturdayStart = new Date(2026, 6, 4).setHours(0, 0, 0, 0);
    expect(
      findEndedShiftOnEndCalendarDay({
        ...overnight,
        nowMs: sundayMorning.getTime(),
      })
    ).toBeNull();
    const ended = findEndedShiftOnEndCalendarDay({
      ...overnight,
      nowMs: sundayMorning.getTime(),
      forcedWorkdayStartMs: saturdayStart,
    });
    expect(ended).not.toBeNull();
    expect(new Date(getShiftStartAtMs(ended!)).getDay()).toBe(6);
    expect(getShiftRemainingMs(ended!, sundayMorning.getTime())).toBe(0);
  });
});

describe("getActiveBreakEndAtMs", () => {
  const shift = {
    segments: [
      { startAtMs: 1_000, endAtMs: 2_000 },
      { startAtMs: 3_000, endAtMs: 5_000 },
    ],
    plannedEndAtMs: 5_000,
    overtimeEndAtMs: null,
  };

  it("reports the end of the gap while inside it", () => {
    expect(getActiveBreakEndAtMs(shift, 2_000)).toBe(3_000);
    expect(getActiveBreakEndAtMs(shift, 2_999)).toBe(3_000);
  });

  it("returns null while working, and at the exact moment work resumes", () => {
    expect(getActiveBreakEndAtMs(shift, 1_500)).toBeNull();
    // 边界属于工作段：3_000 是下半场的第一毫秒，不能还算在午休里。
    expect(getActiveBreakEndAtMs(shift, 3_000)).toBeNull();
    expect(getActiveBreakEndAtMs(shift, 4_000)).toBeNull();
  });

  it("returns null before the shift and after it ends", () => {
    expect(getActiveBreakEndAtMs(shift, 500)).toBeNull();
    expect(getActiveBreakEndAtMs(shift, 9_000)).toBeNull();
  });

  it("returns null for a shift without gaps", () => {
    expect(
      getActiveBreakEndAtMs(
        { segments: [{ startAtMs: 0, endAtMs: 10 }], plannedEndAtMs: 10, overtimeEndAtMs: null },
        5
      )
    ).toBeNull();
  });
});

describe("expandScheduleRange", () => {
  it("includes rest days with planned segments and keys overnight to the start day", () => {
    const monday = new Date(2026, 7, 24, 0, 0);
    const sunday = new Date(2026, 7, 30, 0, 0);
    const days = expandScheduleRange({
      startTime: "09:00",
      endTime: "17:00",
      workdays: [1, 2, 3, 4, 5],
      schedule: { mode: "classic" },
      fromMs: monday.getTime(),
      throughMs: sunday.getTime(),
    });

    expect(days.map((day) => day.dayKey)).toEqual([
      "2026-08-24",
      "2026-08-25",
      "2026-08-26",
      "2026-08-27",
      "2026-08-28",
      "2026-08-29",
      "2026-08-30",
    ]);
    expect(days.filter((day) => day.isWorkday).map((day) => day.dayKey)).toEqual([
      "2026-08-24",
      "2026-08-25",
      "2026-08-26",
      "2026-08-27",
      "2026-08-28",
    ]);
    const saturday = days.find((day) => day.dayKey === "2026-08-29");
    expect(saturday?.isWorkday).toBe(false);
    expect(saturday?.segments).toHaveLength(1);
    expect(saturday!.segments[0].endAtMs - saturday!.segments[0].startAtMs).toBe(
      8 * 60 * 60 * 1000
    );

    const overnight = expandScheduleRange({
      startTime: "22:00",
      endTime: "06:00",
      workdays: [1, 2, 3, 4, 5],
      schedule: { mode: "classic" },
      fromMs: new Date(2026, 7, 28, 0, 0).getTime(),
      throughMs: new Date(2026, 7, 28, 0, 0).getTime(),
    });
    expect(overnight).toHaveLength(1);
    expect(overnight[0].dayKey).toBe("2026-08-28");
    expect(new Date(overnight[0].shiftAnchorStartAtMs).getHours()).toBe(22);
    expect(new Date(overnight[0].segments[0].endAtMs).getDate()).toBe(29);
  });

  it("treats manual off days as rest while still returning planned segments", () => {
    const monday = new Date(2026, 7, 24, 0, 0);
    const sunday = new Date(2026, 7, 30, 0, 0);
    const days = expandScheduleRange({
      startTime: "09:00",
      endTime: "17:00",
      workdays: [1, 2, 3, 4, 5],
      schedule: { mode: "off" },
      fromMs: monday.getTime(),
      throughMs: sunday.getTime(),
    });
    expect(days).toHaveLength(7);
    expect(days.every((day) => day.isWorkday === false)).toBe(true);
    expect(days.every((day) => day.segments.length === 1)).toBe(true);
  });

  it("keeps civil days in the requested timezone", () => {
    const instant = Date.UTC(2026, 7, 24, 16, 0, 0);
    const base = {
      startTime: "09:00",
      endTime: "17:00",
      workdays: [1, 2, 3, 4, 5],
      schedule: { mode: "classic" } as const,
      fromMs: instant,
      throughMs: instant,
    };
    const losAngeles = expandScheduleRange({
      ...base,
      timeZone: "America/Los_Angeles",
    });
    const tokyo = expandScheduleRange({
      ...base,
      timeZone: "Asia/Tokyo",
    });
    expect(losAngeles.map((day) => day.dayKey)).toEqual(["2026-08-24"]);
    expect(tokyo.map((day) => day.dayKey)).toEqual(["2026-08-25"]);
    expect(
      new Date(losAngeles[0].shiftAnchorStartAtMs).toLocaleString("en-US", {
        timeZone: "America/Los_Angeles",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    ).toBe("09:00");
    expect(
      new Date(tokyo[0].shiftAnchorStartAtMs).toLocaleString("en-US", {
        timeZone: "Asia/Tokyo",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    ).toBe("09:00");
  });

  it("does not expand a DST-collapsed same-day clock pair into a 24-hour shift", () => {
    const days = expandScheduleRange({
      startTime: "02:30",
      endTime: "02:45",
      workdays: [0],
      schedule: { mode: "classic" },
      fromMs: Date.parse("2026-03-08T08:00:00.000Z"),
      throughMs: Date.parse("2026-03-08T08:00:00.000Z"),
      timeZone: "America/Los_Angeles",
    });
    expect(days).toHaveLength(1);
    expect(days[0].segments[0].endAtMs - days[0].segments[0].startAtMs).toBe(0);
  });

  it("builds a live shift in the requested timezone", () => {
    const now = new Date("2026-08-24T17:00:00.000Z");
    const shanghai = getShiftBounds("09:00", "17:00", now, "Asia/Shanghai");
    const losAngeles = getShiftBounds("09:00", "17:00", now, "America/Los_Angeles");
    expect(shanghai.start.toISOString()).toBe("2026-08-25T01:00:00.000Z");
    expect(shanghai.end.toISOString()).toBe("2026-08-25T09:00:00.000Z");
    expect(losAngeles.start.toISOString()).toBe("2026-08-24T16:00:00.000Z");
    expect(losAngeles.end.toISOString()).toBe("2026-08-25T00:00:00.000Z");
    expect(startOfCivilDayMs(now.getTime(), "Asia/Shanghai")).toBe(
      Date.parse("2026-08-24T16:00:00.000Z")
    );
  });
});

describe("zoned civil time resolution", () => {
  it("does not invent an overnight shift when a DST gap collapses two same-day clocks", () => {
    const bounds = getShiftBounds(
      "02:30",
      "02:45",
      new Date("2026-03-08T18:00:00.000Z"),
      "America/Los_Angeles"
    );
    expect(bounds.end.getTime() - bounds.start.getTime()).toBe(0);
  });

  it("moves a spring-forward gap forward to the next valid local minute", () => {
    const bounds = getShiftBounds(
      "02:30",
      "04:00",
      new Date("2026-03-08T18:00:00.000Z"),
      "America/Los_Angeles"
    );
    expect(bounds.start.toISOString()).toBe("2026-03-08T10:00:00.000Z");
    expect(bounds.end.toISOString()).toBe("2026-03-08T11:00:00.000Z");
  });

  it("chooses the earlier instant for a fall-back fold", () => {
    const bounds = getShiftBounds(
      "01:30",
      "03:00",
      new Date("2026-11-01T18:00:00.000Z"),
      "America/Los_Angeles"
    );
    expect(bounds.start.toISOString()).toBe("2026-11-01T08:30:00.000Z");
  });
});

describe("overtime pay multiplier (plan 024)", () => {
  const hourMs = 3_600_000;
  const at = (hour: number, minute = 0) => new Date(2026, 10, 4, hour, minute).getTime();
  const shift = () => buildShiftTimeline("09:00", "17:00", new Date(at(10)), { breakStartTime: "12:00", breakDurationMinutes: 60 });

  it("accepts 0 and 0.5 to 5 in tenths, anything else is 1", () => {
    for (const value of [0, 0.5, 1, 1.5, 2.7, 5]) expect(normalizeOvertimePayMultiplier(value)).toBe(value);
    for (const value of [-1, 0.3, 0.05, 5.1, 10, 1.55, Number.NaN, Infinity, null, "2", undefined]) {
      expect(normalizeOvertimePayMultiplier(value)).toBe(1);
    }
  });

  it("scales only the effective time beyond the planned end", () => {
    const extended = extendShiftWithOvertime(shift(), at(19));
    // 7 effective planned hours (lunch excluded), 2 hours of overtime elapsed.
    expect(calculateTimelinePayRatio(extended, at(19))).toBe(9 / 7);
    expect(calculateTimelinePayRatio(extended, at(19), 1)).toBe(9 / 7);
    expect(calculateTimelinePayRatio(extended, at(19), 0)).toBe(1);
    expect(calculateTimelinePayRatio(extended, at(19), 1.5)).toBe((7 + 3) / 7);
    expect(calculateTimelinePayRatio(extended, at(14), 0)).toBe(calculateTimelinePayRatio(extended, at(14)));
    expect(calculateTimelinePayRatio(extended, at(19), 0.3)).toBe(calculateTimelinePayRatio(extended, at(19)));
    expect(overtimeElapsedMs(extended, at(19))).toBe(2 * hourMs);
    expect(overtimeElapsedMs(extended, at(12))).toBe(0);
    expect(overtimeElapsedMs(shift(), at(19))).toBe(0);
  });

  it("compares against pay that ignores overtime", () => {
    const extended = extendShiftWithOvertime(shift(), at(19));
    const comparison = overtimeRateComparison(extended, at(19), 700)!;
    expect(comparison.elapsedOvertimeMs).toBe(2 * hourMs);
    expect(comparison.unpaidHourlyRate).toBeCloseTo(700 / 9);
    expect(comparison.unpaidRateDecreasePercent).toBeCloseTo((1 - 7 / 9) * 100);
    expect(overtimeRateComparison(extended, at(19), null)!.unpaidHourlyRate).toBeNull();
    expect(overtimeRateComparison(shift(), at(19), 700)).toBeNull();
  });
});

describe("overtime pay by kind of day (plan 030)", () => {
  it("puts a statutory holiday first and lets the schedule decide everything else", () => {
    // No entry: the schedule decides.
    expect(overtimeDayKind({ isPlannedRestDay: false })).toBe("workday");
    expect(overtimeDayKind({ isPlannedRestDay: true })).toBe("restDay");
    expect(overtimeDayKind({ isPlannedRestDay: true, holiday: null })).toBe("restDay");
    // A day off in a region that lists no statutory days is a statutory holiday,
    // on a weekday and on a weekend, rostered or not.
    expect(overtimeDayKind({ isPlannedRestDay: false, holiday: { isWorkday: false } })).toBe("holiday");
    expect(overtimeDayKind({ isPlannedRestDay: true, holiday: { isWorkday: false, isStatutory: null } })).toBe("holiday");
    // A region that lists them: a listed day is statutory.
    expect(overtimeDayKind({ isPlannedRestDay: true, holiday: { isWorkday: false, isStatutory: true } })).toBe("holiday");
    expect(overtimeDayKind({ isPlannedRestDay: false, holiday: { isWorkday: false, isStatutory: true } })).toBe("holiday");
    // A rest day moved next to a holiday follows the schedule: a rest day for
    // someone who takes it, a workday for a shift worker rostered on it.
    expect(overtimeDayKind({ isPlannedRestDay: true, holiday: { isWorkday: false, isStatutory: false } })).toBe("restDay");
    expect(overtimeDayKind({ isPlannedRestDay: false, holiday: { isWorkday: false, isStatutory: false } })).toBe("workday");
    // A makeup working day follows the schedule too: a workday for someone
    // who works it (also on a weekend), a rest day for a shift worker whose
    // roster had it off.
    expect(overtimeDayKind({ isPlannedRestDay: false, holiday: { isWorkday: true } })).toBe("workday");
    expect(overtimeDayKind({ isPlannedRestDay: true, holiday: { isWorkday: true } })).toBe("restDay");
    expect(overtimeDayKind({ isPlannedRestDay: false, holiday: { isWorkday: true, isStatutory: false } })).toBe("workday");
  });

  it("keeps a chosen multiplier and otherwise follows the setting for the day", () => {
    const settings = { workday: 0, restDay: 2, holiday: 3 };
    expect(resolveOvertimePayMultiplier(1.5, "restDay", settings)).toBe(1.5);
    // Choosing 1 or unpaid is a choice too.
    expect(resolveOvertimePayMultiplier(1, "holiday", settings)).toBe(1);
    expect(resolveOvertimePayMultiplier(0, "holiday", settings)).toBe(0);
    for (const none of [null, undefined, Number.NaN, 0.3, 5.1, 1.55, -1, "2"]) {
      expect(resolveOvertimePayMultiplier(none, "workday", settings)).toBe(0);
      expect(resolveOvertimePayMultiplier(none, "restDay", settings)).toBe(2);
      expect(resolveOvertimePayMultiplier(none, "holiday", settings)).toBe(3);
      expect(resolveOvertimePayMultiplier(none, null, settings)).toBe(0);
    }
    // No settings, a missing one or an invalid one is the usual rate.
    expect(resolveOvertimePayMultiplier(null, "holiday")).toBe(1);
    expect(resolveOvertimePayMultiplier(null, "holiday", { workday: 0 })).toBe(1);
    expect(resolveOvertimePayMultiplier(null, "restDay", { workday: 0, restDay: 7, holiday: 3 })).toBe(1);
  });

  it("recognises a stored multiplier", () => {
    expect([0, 0.5, 1, 1.5, 3, 5].every(isOvertimePayMultiplier)).toBe(true);
    expect([0.3, 5.1, 1.55, -1, Number.NaN, null, "1"].some(isOvertimePayMultiplier)).toBe(false);
  });
});

describe("an early start pays no more than the scheduled day (plan 030 §4A)", () => {
  const minute = 60_000;
  // 10:00–19:00 with lunch 13:00–14:30: 450 scheduled minutes. Arrived 9:49.
  const t = (h: number, m = 0) => (h * 60 + m) * minute;
  const scheduled = 450 * minute;
  const early: ShiftTimeline = {
    segments: [{ startAtMs: t(9, 49), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }],
    plannedEndAtMs: t(19),
    overtimeEndAtMs: null,
  };
  const withOvertime: ShiftTimeline = {
    segments: [{ startAtMs: t(9, 49), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19, 30) }],
    plannedEndAtMs: t(19),
    overtimeEndAtMs: t(19, 30),
  };
  const ratio = (shift: ShiftTimeline, now: number, m = 1, r = 1) => calculateTimelinePayRatio(shift, now, m, r, scheduled);

  it("accrues from the actual start and stops at the scheduled length", () => {
    expect(ratio(early, t(12))).toBeCloseTo(131 / 450, 12);
    // 18:49: 450 minutes worked, the whole day paid; nothing more until 19:00.
    expect(ratio(early, t(18, 49))).toBe(1);
    expect(ratio(early, t(18, 55))).toBe(1);
    expect(ratio(early, t(19))).toBe(1);
    // Without the scheduled length the day is spread over 461 minutes, as before.
    expect(calculateTimelinePayRatio(early, t(19))).toBe(1);
    expect(calculateTimelinePayRatio(early, t(18, 49))).toBeCloseTo(450 / 461, 12);
  });

  it("pays overtime only past the planned end, at its multiplier, never for the capped minutes", () => {
    // 18:49–19:00 is unpaid regular time; 19:00–19:30 is overtime.
    expect(ratio(withOvertime, t(19))).toBe(1);
    expect(ratio(withOvertime, t(19, 30))).toBeCloseTo(1 + 30 / 450, 12);
    expect(ratio(withOvertime, t(19, 30), 2)).toBeCloseTo(1 + 60 / 450, 12);
    expect(ratio(withOvertime, t(19, 30), 0)).toBe(1);
    expect(overtimeElapsedMs(withOvertime, t(19, 30))).toBe(30 * minute);
  });

  it("leaves a shift without an early start as it was", () => {
    const plain: ShiftTimeline = {
      segments: [{ startAtMs: t(10), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }],
      plannedEndAtMs: t(19),
      overtimeEndAtMs: null,
    };
    for (const now of [t(11), t(18, 49), t(19)]) {
      expect(ratio(plain, now)).toBe(calculateTimelinePayRatio(plain, now));
    }
    // A day off worked keeps its own multiplier on every minute.
    expect(ratio(plain, t(19), 2, 2)).toBe(calculateTimelinePayRatio(plain, t(19), 2, 2));
  });
});
