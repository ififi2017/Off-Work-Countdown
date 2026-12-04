import { describe, it, expect } from "vitest";
import { zonedWeekStartMs, zonedYearStartMs } from "./countdown";
import {
  completedWorkdayIncome,
  completedSummaryEndMs,
  completedWorkdayIncomeByMonth,
  countScheduledWorkdays,
  countScheduledWorkdaysInMonth,
  dailySalaryInMonth,
  countWorkdays,
  earningsForRatio,
  normalizeCountedOvertimeMs,
  overtimeCountScale,
  projectLifetimeGrossIncome,
  startOfWeek,
  startOfYear,
  summarize,
  summarizeRecordsActualAndForecast,
} from "./summary";
import type { WorkScheduleConfig } from "./countdown";

// 2026-07-03 是周五，2026-07-04 周六，2026-07-05 周日
const at = (y: number, m: number, d: number, h = 0) =>
  new Date(y, m - 1, d, h, 0, 0, 0);

const MON_TO_FRI = [1, 2, 3, 4, 5];

describe("startOfWeek", () => {
  it("anchors to Monday", () => {
    expect(startOfWeek(at(2026, 7, 3)).getDate()).toBe(29); // 周五 -> 6/29 周一
    expect(startOfWeek(at(2026, 6, 29)).getDate()).toBe(29); // 周一 -> 自身
  });

  it("sends Sunday back six days, not forward one", () => {
    // getDay() 里周日是 0，天真的 -(0-1) 会把周日推到「下周一」
    const sunday = at(2026, 7, 5);
    const monday = startOfWeek(sunday);
    expect(monday.getDay()).toBe(1);
    expect(monday.getDate()).toBe(29);
    expect(monday.getMonth()).toBe(5); // 六月
  });

  it("clears the time so the day boundary is unambiguous", () => {
    const s = startOfWeek(at(2026, 7, 3, 23));
    expect([s.getHours(), s.getMinutes(), s.getSeconds()]).toEqual([0, 0, 0]);
  });
});

describe("startOfYear", () => {
  it("returns 1 January of the same year", () => {
    const s = startOfYear(at(2026, 7, 3));
    expect([s.getFullYear(), s.getMonth(), s.getDate()]).toEqual([2026, 0, 1]);
  });
});

describe("countWorkdays", () => {
  it("counts a full Monday-to-Friday week", () => {
    expect(countWorkdays(at(2026, 6, 29), at(2026, 7, 4), MON_TO_FRI)).toBe(5);
  });

  it("excludes the end date", () => {
    // 周一到周二（不含周二）只有一天
    expect(countWorkdays(at(2026, 6, 29), at(2026, 6, 30), MON_TO_FRI)).toBe(1);
    expect(countWorkdays(at(2026, 6, 29), at(2026, 6, 29), MON_TO_FRI)).toBe(0);
  });

  it("respects a custom workday set", () => {
    expect(countWorkdays(at(2026, 6, 29), at(2026, 7, 6), [0, 6])).toBe(2);
  });

  it("returns zero when no days are selected", () => {
    expect(countWorkdays(at(2026, 1, 1), at(2026, 12, 31), [])).toBe(0);
  });

  it("counts every weekday of 2026 — 261", () => {
    // 2026-01-01 是周四，全年 365 天：52 整周共 260 个工作日，
    // 余下的 12-31（周四）再加 1
    expect(countWorkdays(at(2026, 1, 1), at(2027, 1, 1), MON_TO_FRI)).toBe(261);
  });

  it("advances by calendar date, so a DST month keeps its day count", () => {
    // 多数北半球时区在三月切换夏令时；按毫秒累加会漏掉或重复一天
    expect(countWorkdays(at(2026, 3, 1), at(2026, 4, 1), [0, 1, 2, 3, 4, 5, 6]))
      .toBe(31);
  });
});

describe("earnings", () => {
  it("rejects overflow when applying elapsed time to a recovered salary", () => {
    expect(earningsForRatio(1e308, 0.5)).toBe(5e307);
    expect(earningsForRatio(1e308, 2)).toBeNull();
    expect(completedWorkdayIncome(22, 1e308)).toBeNull();
  });

  it("keeps live pay-ratio derivation in the shared rules", () => {
    expect(earningsForRatio(1_000, 0.5)).toBe(500);
    expect(earningsForRatio(1_000, 1.25)).toBe(1_250);
    expect(earningsForRatio(null, 1)).toBeNull();
  });

  it("counts only whole completed workdays for Records", () => {
    expect(completedWorkdayIncome(2, 1_000)).toBe(2_000);
    expect(completedWorkdayIncome(2.9, 1_000)).toBe(2_000);
    expect(completedWorkdayIncome(2, null)).toBeNull();
  });
});

describe("lifetime gross income", () => {
  it("uses supplied salaries, leaves gaps at zero, and carries the current salary to retirement", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2020-01-01",
      retirementOn: "2030-01-01",
      periods: [
        {
          startsOn: "2010-01-01",
          endsOn: "2015-01-01",
          salaryAmount: 60_000,
          salaryCadence: "yearly",
        },
      ],
      // 2015-2020 is intentionally absent: an employment gap earns zero.
      currentSalary: { salaryAmount: 10_000, salaryCadence: "monthly" },
    });
    expect(result.historicalGross).toBe(300_000);
    expect(result.projectedGross).toBe(1_200_000);
    expect(result.totalGross).toBe(1_500_000);
  });

  it("does not start current salary before a future rough work year", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2026-01-01",
      retirementOn: "2040-01-01",
      periods: [],
      currentSalary: {
        startsOn: "2030-01-01",
        salaryAmount: 120_000,
        salaryCadence: "yearly",
      },
    });
    expect(result.historicalGross).toBe(0);
    expect(result.projectedGross).toBe(1_200_000);
  });

  it("splits an employment interval at today and clips it at retirement", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2026-07-01",
      retirementOn: "2027-01-01",
      periods: [{
        startsOn: "2026-01-01",
        endsOn: "2035-01-01",
        salaryAmount: 120_000,
        salaryCadence: "yearly",
      }],
    });
    expect(result.historicalGross).toBe(60_000);
    expect(result.projectedGross).toBe(60_000);
    expect(result.totalGross).toBe(120_000);
  });

  it("ignores invalid dates, reversed ranges, and non-positive salaries", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2026-01-01",
      retirementOn: "2030-01-01",
      periods: [
        { startsOn: "2026-02-30", endsOn: null, salaryAmount: 10_000, salaryCadence: "monthly" },
        { startsOn: "2029-01-01", endsOn: "2028-01-01", salaryAmount: 10_000, salaryCadence: "monthly" },
        { startsOn: "2026-01-01", endsOn: null, salaryAmount: 0, salaryCadence: "yearly" },
      ],
    });
    expect(result).toEqual({ historicalGross: 0, projectedGross: 0, totalGross: 0, isValid: true });
  });

  it("keeps the lifetime total stable when today splits a short calendar month", () => {
    const input = {
      retirementOn: "2026-03-31",
      periods: [{
        startsOn: "2026-01-31",
        endsOn: "2026-03-31",
        salaryAmount: 10_000,
        salaryCadence: "monthly" as const,
      }],
    };
    const february = projectLifetimeGrossIncome({ ...input, asOf: "2026-02-15" });
    const march = projectLifetimeGrossIncome({ ...input, asOf: "2026-03-15" });
    expect(february.totalGross).toBe(20_000);
    expect(march.totalGross).toBe(february.totalGross);
    expect(february.historicalGross + february.projectedGross).toBe(february.totalGross);
    expect(march.historicalGross + march.projectedGross).toBe(march.totalGross);
  });

  it("keeps a continued current salary additive across the as-of boundary", () => {
    const calculate = (asOf: string) => projectLifetimeGrossIncome({
      asOf,
      retirementOn: "2026-03-31",
      periods: [{
        startsOn: "2026-01-31",
        endsOn: asOf,
        salaryAmount: 10_000,
        salaryCadence: "monthly",
      }],
      currentSalary: { salaryAmount: 10_000, salaryCadence: "monthly" },
    });
    const february = calculate("2026-02-15");
    const march = calculate("2026-03-15");
    expect(february.totalGross).toBeCloseTo(20_000, 8);
    expect(march.totalGross).toBeCloseTo(february.totalGross, 8);
  });

  it("rejects overlapping employment periods instead of double-paying them", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2026-01-01",
      retirementOn: "2030-01-01",
      periods: [
        { startsOn: "2020-01-01", endsOn: "2025-01-01", salaryAmount: 60_000, salaryCadence: "yearly" },
        { startsOn: "2024-01-01", endsOn: "2026-01-01", salaryAmount: 80_000, salaryCadence: "yearly" },
      ],
    });
    expect(result).toEqual({ historicalGross: 0, projectedGross: 0, totalGross: 0, isValid: false });
  });

  it("cuts stored periods at the current salary instead of overlapping into zero", () => {
    // An open period, one ending next year and one starting next year all
    // reach past today, where the current salary takes over.
    const result = projectLifetimeGrossIncome({
      asOf: "2026-01-01",
      retirementOn: "2028-01-01",
      periods: [
        { startsOn: "2024-01-01", endsOn: null, salaryAmount: 60_000, salaryCadence: "yearly" },
        { startsOn: "2027-01-01", endsOn: "2027-06-01", salaryAmount: 90_000, salaryCadence: "yearly" },
      ],
      currentSalary: { salaryAmount: 10_000, salaryCadence: "monthly" },
    });
    expect(result.isValid).toBe(true);
    expect(result.historicalGross).toBe(60_000 * 2);
    expect(result.projectedGross).toBe(10_000 * 24);
  });

  it("keeps older profiles at the current salary when no decline is saved", () => {
    const input = {
      asOf: "2030-01-01",
      retirementOn: "2040-01-01",
      periods: [],
      currentSalary: { salaryAmount: 120_000, salaryCadence: "yearly" as const },
    };
    expect(projectLifetimeGrossIncome(input).projectedGross).toBe(1_200_000);
    expect(projectLifetimeGrossIncome({ ...input, futureIncomeDecline: null }).projectedGross)
      .toBe(1_200_000);
    expect(projectLifetimeGrossIncome({
      ...input,
      futureIncomeDecline: { startsOn: "2035-06-15", retirementRatio: 1 },
    }).projectedGross).toBeCloseTo(1_200_000, 8);
  });

  it("eases income down from the chosen age to the share at retirement", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2030-01-01",
      retirementOn: "2040-01-01",
      periods: [],
      currentSalary: { salaryAmount: 120_000, salaryCadence: "yearly" },
      futureIncomeDecline: { startsOn: "2035-01-01", retirementRatio: 0.6 },
    });
    // Five years at 100%, then five years falling from 100% to 60%: 80% on average.
    expect(Math.abs(result.projectedGross - 1_080_000)).toBeLessThan(100);
  });

  it("is a straight line: each year of the decline earns less than the one before", () => {
    const year = (from: string, to: string) => projectLifetimeGrossIncome({
      asOf: from,
      retirementOn: "2040-01-01",
      periods: [],
      currentSalary: { startsOn: from, salaryAmount: 120_000, salaryCadence: "yearly" },
      futureIncomeDecline: { startsOn: "2035-01-01", retirementRatio: 0.5 },
    }).projectedGross - projectLifetimeGrossIncome({
      asOf: to,
      retirementOn: "2040-01-01",
      periods: [],
      currentSalary: { startsOn: to, salaryAmount: 120_000, salaryCadence: "yearly" },
      futureIncomeDecline: { startsOn: "2035-01-01", retirementRatio: 0.5 },
    }).projectedGross;
    const years = ["2035", "2036", "2037", "2038", "2039", "2040"].map(value => `${value}-01-01`);
    const earned = years.slice(0, -1).map((from, index) => year(from, years[index + 1]));
    // 95%, 85%, 75%, 65%, 55% of a year's salary.
    [0.95, 0.85, 0.75, 0.65, 0.55].forEach((share, index) =>
      expect(Math.abs(earned[index] - 120_000 * share)).toBeLessThan(200));
  });

  it("continues the decline from where it has reached when the start age has passed", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2035-01-01",
      retirementOn: "2040-01-01",
      periods: [{
        startsOn: "2030-01-01",
        endsOn: "2035-01-01",
        salaryAmount: 120_000,
        salaryCadence: "yearly",
      }],
      currentSalary: { salaryAmount: 120_000, salaryCadence: "yearly" },
      futureIncomeDecline: { startsOn: "2032-01-01", retirementRatio: 0.6 },
    });
    expect(result.historicalGross).toBe(600_000);
    // Three of the decline's eight years are behind: the share now is 85%,
    // falling to 60%; 72.5% on average over the last five years.
    expect(Math.abs(result.projectedGross - 435_000)).toBeLessThan(100);
  });

  it("keeps gaps and history untouched when income falls to zero", () => {
    const result = projectLifetimeGrossIncome({
      asOf: "2030-01-01",
      retirementOn: "2040-01-01",
      periods: [{
        startsOn: "2020-01-01",
        endsOn: "2025-01-01",
        salaryAmount: 60_000,
        salaryCadence: "yearly",
      }],
      currentSalary: {
        startsOn: "2035-01-01",
        salaryAmount: 120_000,
        salaryCadence: "yearly",
      },
      futureIncomeDecline: { startsOn: "2030-01-01", retirementRatio: 0 },
    });
    expect(result.historicalGross).toBe(300_000);
    // The job starts halfway down the line: 50% falling to nothing, a quarter on average.
    expect(Math.abs(result.projectedGross - 150_000)).toBeLessThan(100);
    expect(result.totalGross).toBe(result.historicalGross + result.projectedGross);

    const retired = projectLifetimeGrossIncome({
      asOf: "2040-01-01",
      retirementOn: "2040-01-01",
      periods: [],
      currentSalary: { salaryAmount: 120_000, salaryCadence: "yearly" },
      futureIncomeDecline: { startsOn: "2030-01-01", retirementRatio: 0 },
    });
    expect(retired.projectedGross).toBe(0);
  });

  it("uses the same ratio for equivalent monthly and yearly salaries", () => {
    const calculate = (salaryAmount: number, salaryCadence: "monthly" | "yearly") =>
      projectLifetimeGrossIncome({
        asOf: "2030-04-15",
        retirementOn: "2040-07-01",
        periods: [],
        currentSalary: { salaryAmount, salaryCadence },
        futureIncomeDecline: { startsOn: "2032-07-01", retirementRatio: 0.55 },
      }).projectedGross;
    expect(calculate(10_000, "monthly")).toBeCloseTo(calculate(120_000, "yearly"), 8);
  });

  it("updates the forecast when the saved decline choices change", () => {
    const calculate = (startsOn: string, retirementRatio: number) =>
      projectLifetimeGrossIncome({
        asOf: "2030-01-01",
        retirementOn: "2040-01-01",
        periods: [],
        currentSalary: { salaryAmount: 120_000, salaryCadence: "yearly" },
        futureIncomeDecline: { startsOn, retirementRatio },
      }).projectedGross;
    expect(calculate("2037-01-01", 0.8)).toBeGreaterThan(calculate("2035-01-01", 0.6));
  });
});

describe("records actual and forecast", () => {
  it("counts elapsed saved shifts without visits and keeps only remaining time forecast", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs: 36 * hour,
      days: [0, 24, 48].map(offset => ({
        actualKind: offset < 48 ? "scheduled" as const : null,
        resolvedSegments: [
          { startAtMs: (offset + 9) * hour, endAtMs: (offset + 12) * hour },
          { startAtMs: (offset + 13) * hour, endAtMs: (offset + 18) * hour },
        ],
        plannedSegments: [{ startAtMs: (offset + 9) * hour, endAtMs: (offset + 17) * hour }],
        overtimeSegments: [], observations: [], isActiveAnchor: false,
      })),
    });
    expect(result.actual).toEqual({ days: 2, hours: 11, earnings: 1100 });
    expect(result.forecast).toEqual({ days: 1, hours: 13, earnings: 1300 });
    expect(result.total).toEqual({ days: 3, hours: 24, earnings: 2400 });
  });

  it("pays an hourly wage by each day's own planned hours", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: null,
      hourlyRate: 100,
      asOfMs: 42 * hour,
      days: [0, 24, 48].map(offset => ({
        actualKind: offset < 48 ? "scheduled" as const : null,
        resolvedSegments: [
          { startAtMs: (offset + 9) * hour, endAtMs: (offset + 12) * hour },
          { startAtMs: (offset + 13) * hour, endAtMs: (offset + (offset === 0 ? 15 : 17)) * hour },
        ],
        plannedSegments: [
          { startAtMs: (offset + 9) * hour, endAtMs: (offset + 12) * hour },
          { startAtMs: (offset + 13) * hour, endAtMs: (offset + (offset === 0 ? 15 : 17)) * hour },
        ],
        overtimeSegments: [], observations: [], isActiveAnchor: false,
      })),
    });
    // Day one is 5 hours, day two 7, day three (forecast) 7.
    expect(result.actual).toEqual({ days: 2, hours: 12, earnings: 1200 });
    expect(result.forecast).toEqual({ days: 1, hours: 7, earnings: 700 });
  });

  it("has no hourly earnings without a rate", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 800,
      hourlyRate: null,
      salaryRules: undefined,
      asOfMs: 36 * hour,
      days: [{
        actualKind: "scheduled" as const,
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        overtimeSegments: [], observations: [], isActiveAnchor: false,
      }],
    });
    expect(result.actual.earnings).toBe(800);
  });

  it("keeps recorded work separate and never forecasts the same day twice", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs: 20 * hour,
      days: [
        {
          actualKind: "observed",
          resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
          plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
          overtimeSegments: [{ startAtMs: 17 * hour, endAtMs: 19 * hour }],
          observations: [
            { kind: "started", occurredAtMs: 9 * hour },
            { kind: "stopped", occurredAtMs: 17 * hour },
          ],
          isActiveAnchor: false,
        },
        {
          actualKind: null,
          resolvedSegments: [{ startAtMs: 33 * hour, endAtMs: 41 * hour }],
          plannedSegments: [{ startAtMs: 33 * hour, endAtMs: 41 * hour }],
          overtimeSegments: [],
          observations: [],
          isActiveAnchor: false,
        },
      ],
    });
    expect(result.actual).toEqual({ days: 1, hours: 10, earnings: 1_000 });
    expect(result.actualOvertimeHours).toBe(2);
    expect(result.forecast).toEqual({ days: 1, hours: 8, earnings: 800 });
    expect(result.total).toEqual({ days: 2, hours: 18, earnings: 1_800 });
  });

  it("uses zero for invalid durations and preserves a missing salary", () => {
    const result = summarizeRecordsActualAndForecast({
      dailySalary: null,
      asOfMs: Number.NaN,
      days: [
        {
          actualKind: "observed",
          resolvedSegments: [],
          plannedSegments: [],
          overtimeSegments: [{ startAtMs: Number.NaN, endAtMs: -1 }],
          observations: [{ kind: "started", occurredAtMs: Number.NaN }],
          isActiveAnchor: false,
        },
        {
          actualKind: null,
          resolvedSegments: [{ startAtMs: 99, endAtMs: Number.NaN }],
          plannedSegments: [],
          overtimeSegments: [],
          observations: [],
          isActiveAnchor: false,
        },
      ],
    });
    expect(result.actual).toEqual({ days: 0, hours: 0, earnings: null });
    expect(result.forecast).toEqual({ days: 0, hours: 0, earnings: null });
    expect(result.total).toEqual({ days: 0, hours: 0, earnings: null });
  });

  it("treats an omitted native optional actual kind as forecast", () => {
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs: 0,
      days: [{
        resolvedSegments: [{ startAtMs: 1, endAtMs: 8 * 3_600_000 + 1 }],
        plannedSegments: [{ startAtMs: 1, endAtMs: 8 * 3_600_000 + 1 }],
        overtimeSegments: [],
        observations: [],
        isActiveAnchor: false,
      }],
    });
    expect(result.forecast).toEqual({ days: 1, hours: 8, earnings: 800 });
  });

  it("uses observed start and stop times instead of presenting the plan as actual", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 900,
      asOfMs: 20 * hour,
      days: [{
        actualKind: "observed",
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 18 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 18 * hour }],
        overtimeSegments: [],
        observations: [
          { kind: "started", occurredAtMs: 10 * hour },
          { kind: "stopped", occurredAtMs: 16 * hour },
        ],
        isActiveAnchor: false,
      }],
    });
    // Plan 030 §4A.1a: the hours are what was worked; the pay is a whole day.
    expect(result.actual).toEqual({ days: 1, hours: 6, earnings: 900 });
    expect(result.forecast.days).toBe(0);
  });

  it("excludes the effective schedule lunch gap from observed actual time", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 700,
      asOfMs: 20 * hour,
      days: [{
        actualKind: "observed",
        resolvedSegments: [
          { startAtMs: 9 * hour, endAtMs: 12 * hour },
          { startAtMs: 13 * hour, endAtMs: 17 * hour },
        ],
        plannedSegments: [
          { startAtMs: 9 * hour, endAtMs: 12 * hour },
          { startAtMs: 13 * hour, endAtMs: 17 * hour },
        ],
        overtimeSegments: [],
        observations: [
          { kind: "started", occurredAtMs: 10 * hour },
          { kind: "stopped", occurredAtMs: 16 * hour },
        ],
        isActiveAnchor: false,
      }],
    });
    expect(result.actual).toEqual({ days: 1, hours: 5, earnings: 700 });
  });

  it("uses the original planned duration as the corrected pay denominator", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs: 20 * hour,
      days: [{
        actualKind: "corrected",
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 13 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        overtimeSegments: [],
        observations: [],
        isActiveAnchor: false,
      }],
    });
    // Plan 030 §4A.1a: a whole day at a daily salary, the hours as worked.
    expect(result.actual).toEqual({ days: 1, hours: 4, earnings: 800 });
    // An hourly wage still pays the hours, over the planned day.
    const hourly = summarizeRecordsActualAndForecast({
      dailySalary: null,
      hourlyRate: 100,
      asOfMs: 20 * hour,
      days: [{
        actualKind: "corrected",
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 13 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        overtimeSegments: [],
        observations: [],
        isActiveAnchor: false,
      }],
    });
    expect(hourly.actual).toEqual({ days: 1, hours: 4, earnings: 400 });
  });

  it("unions repeated overtime declarations instead of summing their overlap", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs: 22 * hour,
      days: [{
        actualKind: "corrected",
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 18 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 18 * hour }],
        overtimeSegments: [
          { startAtMs: 18 * hour, endAtMs: 20 * hour },
          { startAtMs: 18 * hour, endAtMs: 21 * hour },
        ],
        observations: [],
        isActiveAnchor: false,
      }],
    });
    expect(result.actual.hours).toBe(12);
    expect(result.actual.earnings).toBeCloseTo(800 * 12 / 9, 8);
  });

  it("does not count the unelapsed end of a current overtime declaration", () => {
    const hour = 3_600_000;
    const result = summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs: 19 * hour,
      days: [{
        actualKind: "observed",
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 18 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 18 * hour }],
        overtimeSegments: [{ startAtMs: 18 * hour, endAtMs: 21 * hour }],
        observations: [{ kind: "started", occurredAtMs: 9 * hour }],
        isActiveAnchor: true,
      }],
    });
    expect(result.actual.hours).toBe(10);
    expect(result.actual.earnings).toBeCloseTo(800 * 10 / 9, 8);
    expect(result.forecast.days).toBe(0);
    expect(result.forecast.hours).toBe(2);
    expect(result.forecast.earnings).toBeCloseTo(800 * 2 / 9, 8);
    expect(result.total.days).toBe(1);
    expect(result.total.hours).toBe(12);
  });

  it("closes a run nobody stopped at the planned end instead of dropping the day", () => {
    const hour = 3_600_000;
    const monthLater = 35 * 24 * hour;
    const run = (isActiveAnchor: boolean, asOfMs: number) => summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs,
      days: [{
        actualKind: "observed",
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        overtimeSegments: [],
        observations: [{ kind: "started", occurredAtMs: 9 * hour }],
        isActiveAnchor,
      }],
    });
    // A month later it neither runs to today nor earns nothing: it ends with the shift.
    expect(run(false, monthLater).actual).toEqual({ days: 1, hours: 8, earnings: 800 });
    // The day that owns the running shift still runs to now.
    expect(run(true, 12 * hour).actual).toEqual({ days: 1, hours: 3, earnings: 300 });
  });

});

describe("summarize", () => {
  const base = {
    workdays: MON_TO_FRI,
    plannedDailyHours: 9,
    dailySalary: 1000,
  };

  it("counts alternating and rotation patterns through the shared schedule rule", () => {
    expect(countScheduledWorkdays(
      at(2026, 6, 29),
      at(2026, 7, 13),
      MON_TO_FRI,
      {
        mode: "alternating",
        referenceWeekStartMs: at(2026, 6, 29).getTime(),
        referenceWeekType: "single",
        singleWeekendWorkday: 6,
      }
    )).toBe(11);
    expect(countScheduledWorkdays(
      at(2026, 7, 1),
      at(2026, 7, 9),
      [],
      {
        mode: "rotation",
        rotationAnchorMs: at(2026, 7, 1).getTime(),
        rotationWorkDays: 2,
        rotationRestDays: 2,
      }
    )).toBe(4);
  });

  it("counts finished days in full and today by its progress", () => {
    // 周三午间，本周已完成周一、周二，今天走了一半
    const s = summarize({
      ...base,
      periodStart: at(2026, 6, 29), // 周一
      asOf: at(2026, 7, 1, 13),
      currentShiftStart: at(2026, 7, 1, 9), // 周三
      currentShiftEnd: at(2026, 7, 1, 18),
      todayProgress: 50,
    });
    expect(s.days).toBeCloseTo(2.5);
    expect(s.hours).toBeCloseTo(22.5);
    expect(s.earnings).toBeCloseTo(2500);
  });

  it("pays an hourly wage for the hours counted", () => {
    const s = summarize({
      ...base,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 7, 1, 13),
      currentShiftStart: at(2026, 7, 1, 9),
      currentShiftEnd: at(2026, 7, 1, 18),
      todayProgress: 50,
      dailySalary: null,
      hourlyRate: 100,
      todayPlannedHours: 8,
    });
    // Two completed 9-hour days, then half of today's 8 planned hours.
    expect(s.earnings).toBeCloseTo(2200);
    expect(summarize({ ...base, periodStart: at(2026, 6, 29), asOf: at(2026, 7, 1, 13),
      currentShiftStart: at(2026, 7, 1, 9), currentShiftEnd: at(2026, 7, 1, 18), todayProgress: 50,
      dailySalary: null, hourlyRate: Number.NaN }).earnings).toBe(null);
  });

  it("ignores today when it is not a workday", () => {
    const s = summarize({
      ...base,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 7, 4, 13),
      currentShiftStart: at(2026, 7, 4, 9), // 周六
      currentShiftEnd: at(2026, 7, 4, 18),
      todayProgress: 80,
    });
    expect(s.days).toBe(5); // 周一至周五，周六不计
  });

  it("clamps progress into 0-100", () => {
    const over = summarize({
      ...base,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 6, 29, 13),
      currentShiftStart: at(2026, 6, 29, 9),
      currentShiftEnd: at(2026, 6, 29, 18),
      todayProgress: 250,
    });
    expect(over.days).toBe(1);

    const under = summarize({
      ...base,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 6, 29, 13),
      currentShiftStart: at(2026, 6, 29, 9),
      currentShiftEnd: at(2026, 6, 29, 18),
      todayProgress: -40,
    });
    expect(under.days).toBe(0);
  });

  it("reports null earnings when no salary is configured", () => {
    const s = summarize({
      ...base,
      dailySalary: null,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 7, 1, 13),
      currentShiftStart: at(2026, 7, 1, 9),
      currentShiftEnd: at(2026, 7, 1, 18),
      todayProgress: 0,
    });
    expect(s.earnings).toBeNull();
    expect(s.hours).toBeCloseTo(18); // 两天 × 9 小时
  });

  it("uses the night shift's start day for workday and week ownership", () => {
    const s = summarize({
      ...base,
      plannedDailyHours: 8,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 7, 4, 2),
      currentShiftStart: at(2026, 7, 3, 22), // 周五开始，周六凌晨仍算周五
      currentShiftEnd: at(2026, 7, 4, 6),
      todayProgress: 50,
    });
    expect(s.days).toBeCloseTo(4.5);
    expect(s.hours).toBeCloseTo(36);
  });

  it("does not carry a Sunday night shift into Monday's new week", () => {
    const s = summarize({
      ...base,
      plannedDailyHours: 8,
      periodStart: at(2026, 7, 6), // 周一
      asOf: at(2026, 7, 6, 2),
      currentShiftStart: at(2026, 7, 5, 22), // 上一周周日开始
      currentShiftEnd: at(2026, 7, 6, 6),
      todayProgress: 50,
    });
    expect(s).toEqual({ days: 0, hours: 0, earnings: 0 });
  });

  it("does not carry a New Year's Eve night shift into the new year", () => {
    const s = summarize({
      ...base,
      plannedDailyHours: 8,
      periodStart: at(2027, 1, 1),
      asOf: at(2027, 1, 1, 2),
      currentShiftStart: at(2026, 12, 31, 22),
      currentShiftEnd: at(2027, 1, 1, 6),
      todayProgress: 50,
    });
    expect(s).toEqual({ days: 0, hours: 0, earnings: 0 });
  });

  it("does not pull a future shift into the current week", () => {
    const s = summarize({
      ...base,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 7, 5, 20), // 周日，下一班是下周一
      currentShiftStart: at(2026, 7, 6, 9),
      currentShiftEnd: at(2026, 7, 6, 18),
      todayProgress: 0,
    });
    expect(s).toEqual({ days: 5, hours: 45, earnings: 5000 });
  });

  it("subtracts configured lunch from completed days", () => {
    const s = summarize({
      ...base,
      plannedDailyHours: 8,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 7, 1, 9),
      currentShiftStart: at(2026, 7, 1, 9),
      currentShiftEnd: at(2026, 7, 1, 18),
      todayProgress: 0,
    });
    expect(s.hours).toBe(16); // 周一、周二各 8 个有效工时
  });

  it("uses today's effective hours and linear overtime pay without changing past days", () => {
    const s = summarize({
      ...base,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 7, 1, 20),
      currentShiftStart: at(2026, 7, 1, 9),
      currentShiftEnd: at(2026, 7, 1, 20),
      todayProgress: 100,
      todayEffectiveHours: 10,
      todayPayRatio: 1.25,
    });
    expect(s.days).toBe(3);
    expect(s.hours).toBe(28); // 两个名义 9 小时工作日 + 今日 10 小时
    expect(s.earnings).toBe(3250); // 两个日薪 + 今日按 1.25 日薪
  });

  it("keeps Monday's overtime on Tuesday when the host supplies recorded earlier days", () => {
    const tuesday = {
      ...base,
      dailySalary: 1000,
      periodStart: at(2026, 6, 29), // Monday
      asOf: at(2026, 6, 30, 13),
      currentShiftStart: at(2026, 6, 30, 9),
      currentShiftEnd: at(2026, 6, 30, 17),
      plannedDailyHours: 8,
      todayProgress: 50,
      todayEffectiveHours: 8,
      todayPayRatio: 0.5,
    };
    // Estimated, Monday is one plain day.
    expect(summarize(tuesday).earnings).toBe(1500);
    // Monday ran to 10 h on an 8 h plan: its 1.25 of the daily pay stays 1.25.
    const recorded = { days: 1, hours: 10, earnings: 1250 };
    const result = summarize({ ...tuesday, completed: recorded });
    expect(result.earnings).toBe(1750);
    expect(result.hours).toBe(14);
    expect(result.days).toBe(1.5);
    expect(completedSummaryEndMs(tuesday)).toBe(at(2026, 6, 30).getTime());
  });

  it("adds only today's live share to recorded days, whatever the pay basis", () => {
    const live = {
      ...base,
      periodStart: at(2026, 6, 29),
      asOf: at(2026, 6, 30, 13),
      currentShiftStart: at(2026, 6, 30, 9),
      currentShiftEnd: at(2026, 6, 30, 17),
      plannedDailyHours: 8,
      todayProgress: 50,
      todayEffectiveHours: 8,
      todayPayRatio: 0.5,
      completed: { days: 1, hours: 10, earnings: 1250 },
    };
    expect(summarize({ ...live, hourlyRate: 100, todayPlannedHours: 8 }).earnings).toBe(1250 + 400);
    expect(summarize({ ...live, dailySalary: null }).earnings).toBeNull();
    expect(summarize({ ...live, completed: { days: 1, hours: 10, earnings: null } }).earnings).toBeNull();
  });

  it("counts later workdays after a completed shift snapshot becomes stale", () => {
    const s = summarize({
      ...base,
      periodStart: at(2026, 6, 29), // 周一
      asOf: at(2026, 7, 1, 13), // 页面一直开到周三
      currentShiftStart: at(2026, 6, 29, 9),
      currentShiftEnd: at(2026, 6, 29, 18),
      todayProgress: 100,
    });
    expect(s).toEqual({ days: 2, hours: 18, earnings: 2000 });
  });

  it("counts the week in the records time zone, not the host calendar", () => {
    // 2026-07-06 04:00 UTC is Monday afternoon in Tokyo and still Sunday evening
    // in Los Angeles. The same asOf must not share a week boundary.
    const asOfMs = Date.parse("2026-07-06T04:00:00.000Z");
    const shiftStartMs = Date.parse("2026-07-06T00:00:00.000Z");
    const tokyo = summarize({
      ...base,
      periodStart: new Date(zonedWeekStartMs(asOfMs, "Asia/Tokyo")),
      asOf: new Date(asOfMs),
      currentShiftStart: new Date(shiftStartMs),
      currentShiftEnd: new Date(shiftStartMs + 9 * 3_600_000),
      todayProgress: 0,
      timeZone: "Asia/Tokyo",
    });
    const losAngeles = summarize({
      ...base,
      periodStart: new Date(zonedWeekStartMs(asOfMs, "America/Los_Angeles")),
      asOf: new Date(asOfMs),
      currentShiftStart: new Date(shiftStartMs),
      currentShiftEnd: new Date(shiftStartMs + 9 * 3_600_000),
      todayProgress: 0,
      timeZone: "America/Los_Angeles",
    });
    expect(tokyo.days).not.toBe(losAngeles.days);
  });

  it("counts the year in the records time zone, not the host calendar", () => {
    const asOfMs = Date.parse("2026-01-01T04:00:00.000Z");
    const tokyo = summarize({
      ...base,
      periodStart: new Date(zonedYearStartMs(asOfMs, "Asia/Tokyo")),
      asOf: new Date(asOfMs),
      currentShiftStart: new Date(asOfMs),
      currentShiftEnd: new Date(asOfMs + 9 * 3_600_000),
      todayProgress: 0,
      timeZone: "Asia/Tokyo",
    });
    const losAngeles = summarize({
      ...base,
      periodStart: new Date(zonedYearStartMs(asOfMs, "America/Los_Angeles")),
      asOf: new Date(asOfMs),
      currentShiftStart: new Date(asOfMs),
      currentShiftEnd: new Date(asOfMs + 9 * 3_600_000),
      todayProgress: 0,
      timeZone: "America/Los_Angeles",
    });
    expect(tokyo.days).not.toBe(losAngeles.days);
  });
});

describe("Records monthly salary accrues per scheduled workday", () => {
  const hour = 3_600_000;
  const monthlyRules = {
    salaryAmount: "10000", salaryType: "monthly" as const,
    workdays: MON_TO_FRI, annualBonusMonths: 0, timeZoneIdentifier: "UTC",
  };
  function monthDays(year: number, month: number, kind: "scheduled" | null = null, throughDay = 31) {
    return Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, index) => {
      const start = Date.UTC(year, month - 1, index + 1, 9);
      if (!MON_TO_FRI.includes(new Date(start).getUTCDay())) return null;
      const segments = [{ startAtMs: start, endAtMs: start + 8 * hour }];
      return {
        dayKey: new Date(start).toISOString().slice(0, 10),
        actualKind: index + 1 <= throughDay ? kind : null,
        resolvedSegments: segments, plannedSegments: segments,
        overtimeSegments: [], observations: [], isActiveAnchor: false,
      };
    }).filter(value => value !== null);
  }
  type RecordsForecastInput = Parameters<typeof summarizeRecordsActualAndForecast>[0];
  const run = (
    days: RecordsForecastInput["days"],
    rules: RecordsForecastInput["salaryRules"] = monthlyRules,
    asOfMs = Date.UTC(2025, 0, 1),
  ) =>
    summarizeRecordsActualAndForecast({ days, dailySalary: 10000 / 22, asOfMs, salaryRules: rules });

  it.each([2, 4, 7, 9])("pays the full salary over a month's scheduled workdays (month %i)", month => {
    // 20, 22, 23 and 22 workdays: the divisor follows the month, never 22.
    const result = run(monthDays(2026, month));
    expect(result.forecast.earnings).toBeCloseTo(10000, 8);
  });

  it("pays nothing for rest days and ignores a calendar-day split", () => {
    // Saturday and Sunday are absent from `days`; the period lists them anyway.
    const result = summarizeRecordsActualAndForecast({
      days: monthDays(2026, 9).slice(0, 5),
      periodDayKeys: Array.from({ length: 30 }, (_, i) => `2026-09-${String(i + 1).padStart(2, "0")}`),
      dailySalary: 10000 / 22, asOfMs: Date.UTC(2025, 0, 1), salaryRules: monthlyRules,
    });
    expect(result.total.earnings).toBeCloseTo(5 * 10000 / 22, 8);
  });

  it("keeps the annual-bonus smoothing", () => {
    const result = run(monthDays(2026, 2), { ...monthlyRules, annualBonusMonths: 2 });
    expect(result.total.earnings).toBeCloseTo(10000 * 14 / 12, 8);
  });

  it("splits actual and forecast by the day, and pays a part day as a whole day", () => {
    const days = monthDays(2026, 9, "scheduled", 4);
    // Sep 1 was a 7 h correction of its 8 h plan.
    const corrected = {
      ...days[0],
      actualKind: "corrected" as const,
      resolvedSegments: [{
        startAtMs: days[0].resolvedSegments[0].startAtMs,
        endAtMs: days[0].resolvedSegments[0].startAtMs + 7 * hour,
      }],
    };
    const result = run([corrected, ...days.slice(1)], monthlyRules, Date.UTC(2026, 8, 5));
    const daily = 10000 / 22;
    expect(result.actual.hours).toBe(7 + 3 * 8);
    // Plan 030 §4A.1a: a workday pays a whole day, however long it was.
    expect(result.actual.earnings).toBeCloseTo(daily * 4, 8);
    expect(result.forecast.earnings).toBeCloseTo(daily * 18, 8);
  });

  it("splits adjacent months at their own scheduled workday counts", () => {
    const feb = monthDays(2026, 2), mar = monthDays(2026, 3);
    const result = run([...feb.slice(-2), ...mar.slice(0, 3)]);
    expect(result.total.earnings).toBeCloseTo(10000 * (2 / 20 + 3 / 22), 8);
  });

  it("pays twelve full monthly salaries over a full year", () => {
    const result = run(Array.from({ length: 12 }, (_, index) => monthDays(2026, index + 1)).flat());
    expect(result.total.earnings).toBeCloseTo(120000, 7);
  });

  it("pays only the days inside the employment span", () => {
    // Employed in September only; the months around it have no days to pay.
    const result = run([...monthDays(2026, 9)]);
    expect(result.total.earnings).toBeCloseTo(10000, 8);
    expect(run([]).total.earnings).toBe(0);
  });

  it("keeps the configured working days as an explicit fixed override", () => {
    const result = run(monthDays(2026, 2).slice(0, 4), {
      ...monthlyRules, monthlyWorkingDays: 20, dailySalaryBasis: "fixed",
    });
    expect(result.total.earnings).toBeCloseTo(4 * 500, 8);
  });

  it("falls back to the fixed divisor in manual mode", () => {
    const result = run(monthDays(2026, 2).slice(0, 2), {
      ...monthlyRules, monthlyWorkingDays: 20, schedule: { mode: "off" },
    });
    expect(result.total.earnings).toBeCloseTo(2 * 500, 8);
  });

  it("pays a rotation schedule a full month, not 16 of 22 days of it", () => {
    // Two on, two off: 16 workdays in this 30-day month.
    const rotation: WorkScheduleConfig = {
      mode: "rotation", rotationAnchorMs: Date.UTC(2026, 8, 1), rotationWorkDays: 2, rotationRestDays: 2,
    };
    const workdaysInMonth = countScheduledWorkdaysInMonth({
      anchorMs: Date.UTC(2026, 8, 15), workdays: MON_TO_FRI, schedule: rotation, timeZone: "UTC",
    });
    const days = Array.from({ length: 30 }, (_, index) => {
      const key = `2026-09-${String(index + 1).padStart(2, "0")}`;
      const start = Date.parse(`${key}T09:00:00Z`);
      const on = index % 4 < 2;
      const segments = on ? [{ startAtMs: start, endAtMs: start + 8 * hour }] : [];
      return { dayKey: key, resolvedSegments: segments, plannedSegments: segments, overtimeSegments: [], observations: [], isActiveAnchor: false };
    });
    const result = run(days, { ...monthlyRules, schedule: rotation });
    expect(workdaysInMonth).toBe(16);
    expect(result.total.earnings).toBeCloseTo(10000, 8);
  });

  it("pays overtime linearly on a monthly salary, like the timer", () => {
    const day = monthDays(2026, 9, "scheduled", 30)[0];
    const start = day.plannedSegments[0].startAtMs;
    const result = run([{
      ...day,
      overtimeSegments: [{ startAtMs: start + 8 * hour, endAtMs: start + 10 * hour }],
    }], monthlyRules, Date.UTC(2026, 9, 1));
    expect(result.actual.earnings).toBeCloseTo((10000 / 22) * 1.25, 8);
  });

  it("keeps daily wages proportional to attended days", () => {
    const days = monthDays(2026, 2);
    const result = summarizeRecordsActualAndForecast({
      days, dailySalary: 500, asOfMs: Date.UTC(2026, 0, 1),
      salaryRules: { ...monthlyRules, salaryType: "daily", salaryAmount: "500" },
    });
    expect(result.total.earnings).toBe(days.length * 500);
  });
});

describe("forecast pays what the day holds (defect 6)", () => {
  const hour = 3_600_000;
  const planned = [{ startAtMs: 9 * hour, endAtMs: 17 * hour }];
  const forecast = (resolved: typeof planned, extra = {}) => summarizeRecordsActualAndForecast({
    dailySalary: 800, asOfMs: 0,
    days: [{
      resolvedSegments: resolved, plannedSegments: planned,
      overtimeSegments: [], observations: [], isActiveAnchor: false, ...extra,
    }],
  });

  it("pays a whole day for a shortened day or leave, and as held for a day off", () => {
    // Plan 030 §4A.1a: a shortened workday and logged leave pay a whole day.
    expect(forecast([{ startAtMs: 9 * hour, endAtMs: 13 * hour }]).forecast.earnings).toBe(800);
    expect(forecast(planned).forecast.earnings).toBe(800);
    expect(forecast([], { regularPay: "paidLeave" }).forecast).toEqual({ days: 0, hours: 0, earnings: 800 });
    expect(forecast([{ startAtMs: 9 * hour, endAtMs: 13 * hour }], { regularPay: "asWorked" }).forecast.earnings).toBe(400);
  });

  it("pays an hourly wage by the hours held", () => {
    const result = summarizeRecordsActualAndForecast({
      dailySalary: null, hourlyRate: 100, asOfMs: 0,
      days: [{
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 13 * hour }], plannedSegments: planned,
        overtimeSegments: [], observations: [], isActiveAnchor: false,
      }],
    });
    expect(result.forecast.earnings).toBe(400);
  });

  it("pays rest-day overtime at the hourly rate the usual day implies", () => {
    const overtime = [{ startAtMs: 9 * hour, endAtMs: 13 * hour }];
    const day = {
      actualKind: "scheduled" as const, resolvedSegments: [], plannedSegments: [],
      overtimeSegments: overtime, observations: [], isActiveAnchor: false,
    };
    const run = (extra: object) => summarizeRecordsActualAndForecast({
      dailySalary: 800, asOfMs: 24 * hour, days: [day], ...extra,
    });
    // 800 over an 8 h usual day is 100 an hour: four hours earn 400, not 800.
    expect(run({ normalPlannedMs: 8 * hour }).actual.earnings).toBe(400);
    expect(run({ normalPlannedMs: 8 * hour }).actualOvertimeHours).toBe(4);
    // Without a usual day there is no rate to infer; the day pays whole.
    expect(run({}).actual.earnings).toBe(800);
    const hourly = summarizeRecordsActualAndForecast({
      dailySalary: null, hourlyRate: 100, asOfMs: 24 * hour, days: [day], normalPlannedMs: 8 * hour,
    });
    expect(hourly.actual.earnings).toBe(400);
  });
});

describe("scheduled-month daily pay (plan 024)", () => {
  const zone = "Asia/Shanghai";
  const salary = {
    amount: "22000",
    type: "monthly" as const,
    monthlyWorkingDays: 22,
    annualBonusMonths: 0,
    basis: "scheduledMonth" as const,
  };
  const classic = { mode: "classic" as const };
  const off = { mode: "off" as const };
  const utc = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 4);

  it("counts a civil month's scheduled workdays in the given zone", () => {
    const count = (m: number, schedule = classic) =>
      countScheduledWorkdaysInMonth({ anchorMs: utc(2026, m, 15), workdays: MON_TO_FRI, schedule, timeZone: zone });
    expect(count(2)).toBe(20);
    expect(count(3)).toBe(22);
    expect(count(3, off)).toBe(0);
  });

  it("divides each month by its own count, and falls back without one", () => {
    const daily = (m: number, schedule = classic) =>
      dailySalaryInMonth({ salary, anchorMs: utc(2026, m, 15), workdays: MON_TO_FRI, schedule, timeZone: zone });
    expect(daily(2)).toBe(22000 / 20);
    expect(daily(3)).toBe(22000 / 22);
    expect(daily(3, off)).toBe(22000 / 22);
    expect(
      dailySalaryInMonth({ salary: { ...salary, basis: "fixed" }, anchorMs: utc(2026, 2, 15), workdays: MON_TO_FRI, schedule: classic, timeZone: zone })
    ).toBe(22000 / 22);
  });

  it("splits a summary at the month boundary", () => {
    const base = {
      periodStart: new Date(utc(2026, 2, 26)),
      asOf: new Date(utc(2026, 3, 3)),
      workdays: MON_TO_FRI,
      schedule: classic,
      currentShiftStart: new Date(Date.UTC(2026, 2, 3, 1)),
      currentShiftEnd: new Date(Date.UTC(2026, 2, 3, 9)),
      plannedDailyHours: 8,
      todayProgress: 50,
      dailySalary: 1000,
      todayEffectiveHours: 8,
      todayPayRatio: 0.5,
      timeZone: zone,
    };
    // Feb 26, 27 (Thu, Fri) at 22000/20, Mar 2 (Mon) at 22000/22, then half of Mar 3.
    expect(summarize({ ...base, salary }).earnings).toBe(2 * 1100 + 1000 + 500);
    expect(summarize(base).earnings).toBe(3.5 * 1000);
    expect(summarize({ ...base, salary: { ...salary, basis: "fixed" } }).earnings).toBe(3.5 * 1000);
  });

  it("sums records income per month", () => {
    const months = [
      { anchorMs: utc(2026, 2, 10), count: 10 },
      { anchorMs: utc(2026, 3, 10), count: 4 },
    ];
    expect(
      completedWorkdayIncomeByMonth({ months, salary, workdays: MON_TO_FRI, schedule: classic, timeZone: zone })
    ).toBe(10 * 1100 + 4 * 1000);
  });
});

describe("overtime pay multiplier in Records (plan 024)", () => {
  const hour = 3_600_000;
  const day = (multiplier?: number | null, asOfHours = 24) => summarizeRecordsActualAndForecast({
    dailySalary: 800,
    asOfMs: asOfHours * hour,
    days: [{
      actualKind: "scheduled" as const,
      resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
      plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
      overtimeSegments: [{ startAtMs: 17 * hour, endAtMs: 19 * hour }],
      ...(multiplier === undefined ? {} : { overtimePayMultiplier: multiplier }),
      observations: [],
      isActiveAnchor: false,
    }],
  });

  it("multiplies only the overtime part of a day", () => {
    expect(day().actual.earnings).toBe(1000);
    expect(day(1).actual.earnings).toBe(1000);
    expect(day(0).actual.earnings).toBe(800);
    expect(day(1.5).actual.earnings).toBe(1100);
    expect(day(2).actual.earnings).toBe(1200);
    expect(day(0.3).actual.earnings).toBe(1000);
    expect(day(0).actual.hours).toBe(10);
    expect(day(0).actualOvertimeHours).toBe(2);
  });

  it("applies the multiplier to overtime still ahead of now", () => {
    const running = (multiplier: number) => summarizeRecordsActualAndForecast({
      dailySalary: 800,
      asOfMs: 18 * hour,
      days: [{
        actualKind: "scheduled" as const,
        resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
        overtimeSegments: [{ startAtMs: 17 * hour, endAtMs: 20 * hour }],
        overtimePayMultiplier: multiplier,
        observations: [],
        isActiveAnchor: true,
      }],
    });
    expect(running(2).actual.earnings).toBe(1000);
    expect(running(0).forecast.earnings).toBe(0);
    expect(running(2).forecast.earnings).toBe(400);
  });
});

describe("counted overtime hours in Records (plan 024)", () => {
  const hour = 3_600_000;
  const run = (counted?: number | null, multiplier?: number, asOfHours = 24) => summarizeRecordsActualAndForecast({
    dailySalary: 800,
    asOfMs: asOfHours * hour,
    days: [{
      actualKind: "scheduled" as const,
      resolvedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
      plannedSegments: [{ startAtMs: 9 * hour, endAtMs: 17 * hour }],
      overtimeSegments: [{ startAtMs: 18 * hour, endAtMs: 21 * hour }],
      ...(counted === undefined ? {} : { overtimeCountedMs: counted }),
      ...(multiplier === undefined ? {} : { overtimePayMultiplier: multiplier }),
      observations: [],
      isActiveAnchor: false,
    }],
  });

  it("validates the stored value", () => {
    for (const value of [0, 1, 1.5 * hour, 24 * hour]) expect(normalizeCountedOvertimeMs(value)).toBe(value);
    for (const value of [-1, 24 * hour + 1, Number.NaN, Infinity, null, "1", undefined]) {
      expect(normalizeCountedOvertimeMs(value)).toBeNull();
    }
    expect(overtimeCountScale(3 * hour, 1.5 * hour)).toBe(0.5);
    expect(overtimeCountScale(0, hour)).toBe(1);
    expect(overtimeCountScale(3 * hour, null)).toBe(1);
  });

  it("replaces the measured overtime in hours and pay", () => {
    expect(run().actualOvertimeHours).toBe(3);
    expect(run().actual.earnings).toBe(800 * 11 / 8);
    expect(run(2.5 * hour).actualOvertimeHours).toBe(2.5);
    expect(run(2.5 * hour).actual.hours).toBe(10.5);
    expect(run(2.5 * hour).actual.earnings).toBe(800 * 10.5 / 8);
    expect(run(2.5 * hour, 2).actual.earnings).toBe(800 * (8 + 5) / 8);
    expect(run(0).actualOvertimeHours).toBe(0);
    expect(run(0).actual.earnings).toBe(800);
    expect(run(4 * hour).actualOvertimeHours).toBe(4);
    expect(run(-1).actualOvertimeHours).toBe(3);
    expect(run(25 * hour).actualOvertimeHours).toBe(3);
  });

  it("scales overtime that is still in progress", () => {
    expect(run(1.5 * hour, undefined, 19.5).actualOvertimeHours).toBe(0.75);
  });
});

describe("overtime pay follows the setting for the kind of day (plan 030)", () => {
  const hour = 3_600_000;
  const dayMs = 24 * hour;
  type Day = Parameters<typeof summarizeRecordsActualAndForecast>[0]["days"][number];
  const workday = (index: number, overtimeHours = 0, extra: Partial<Day> = {}): Day => ({
    actualKind: "scheduled",
    resolvedSegments: [{ startAtMs: index * dayMs + 9 * hour, endAtMs: index * dayMs + 16.5 * hour }],
    plannedSegments: [{ startAtMs: index * dayMs + 9 * hour, endAtMs: index * dayMs + 16.5 * hour }],
    overtimeSegments: overtimeHours > 0
      ? [{ startAtMs: index * dayMs + 16.5 * hour, endAtMs: index * dayMs + (16.5 + overtimeHours) * hour }]
      : [],
    observations: [],
    isActiveAnchor: false,
    ...extra,
  });
  // A day the plan left free: no regular work, every hour is overtime.
  const dayOff = (index: number, kind: "restDay" | "holiday", extra: Partial<Day> = {}): Day => ({
    actualKind: "corrected",
    resolvedSegments: [],
    plannedSegments: [],
    overtimeSegments: [{ startAtMs: index * dayMs + 9 * hour, endAtMs: index * dayMs + 16.5 * hour }],
    overtimeDayKind: kind,
    observations: [],
    isActiveAnchor: false,
    ...extra,
  });
  // 21 workdays at 1,000 a day and 7.5 hours; six of them ran 2.5 hours over
  // (15 hours), plus 7.5 hours on a rest day and 7.5 hours on a holiday.
  const month: Day[] = [
    ...Array.from({ length: 21 }, (_, index) => workday(index, index < 6 ? 2.5 : 0)),
    dayOff(21, "restDay"),
    dayOff(22, "holiday"),
  ];
  const pay = (days: Day[], overtimePay?: { workday: number; restDay: number; holiday: number }) =>
    summarizeRecordsActualAndForecast({
      dailySalary: 1000, asOfMs: 40 * dayMs, normalPlannedMs: 7.5 * hour, days,
      ...(overtimePay ? { overtimePay } : {}),
    });

  it("prices one month three ways without touching its hours", () => {
    const usual = pay(month, { workday: 1, restDay: 1, holiday: 1 });
    const split = pay(month, { workday: 0, restDay: 2, holiday: 3 });
    const unpaid = pay(month, { workday: 0, restDay: 0, holiday: 0 });
    expect(usual.actual.earnings).toBe(25_000);
    expect(split.actual.earnings).toBe(26_000);
    expect(unpaid.actual.earnings).toBe(21_000);
    for (const summary of [usual, split, unpaid]) {
      expect(summary.actualOvertimeHours).toBe(30);
      expect(summary.actual.hours).toBe(21 * 7.5 + 30);
      expect(summary.actual.days).toBe(23);
    }
    // No settings is the usual rate for every kind, as before plan 030.
    expect(pay(month).actual.earnings).toBe(25_000);
  });

  it("keeps a multiplier chosen for one day whatever the settings become", () => {
    const days = [workday(0, 2.5, { overtimePayMultiplier: 1.5 }), workday(1, 2.5), workday(2, 2.5, { overtimePayMultiplier: 1 })];
    const overtimePaid = (settings: { workday: number; restDay: number; holiday: number }) =>
      (pay(days, settings).actual.earnings ?? 0) - 3000;
    // 2.5 hours is a third of the day: 500 at 1.5x, the setting, 333.33 at a chosen 1x.
    expect(overtimePaid({ workday: 0, restDay: 2, holiday: 3 })).toBeCloseTo(500 + 0 + 1000 / 3);
    expect(overtimePaid({ workday: 2, restDay: 2, holiday: 3 })).toBeCloseTo(500 + 2000 / 3 + 1000 / 3);
  });

  it("lets a stored value that is no multiplier follow the setting", () => {
    const days = [workday(0, 2.5, { overtimePayMultiplier: 0.3 })];
    expect(pay(days, { workday: 0, restDay: 2, holiday: 3 }).actual.earnings).toBe(1000);
    expect(pay(days).actual.earnings).toBeCloseTo(1000 + 1000 / 3);
  });

  it("uses the holiday setting only for the part past the plan when the holiday was a planned shift", () => {
    const rostered = [workday(0, 2.5, { overtimeDayKind: "holiday" })];
    expect(pay(rostered, { workday: 0, restDay: 2, holiday: 3 }).actual.earnings).toBe(1000 + 1000);
  });

  it("prices a moved rest day and a makeup working day by their own kind", () => {
    const settings = { workday: 1.5, restDay: 2, holiday: 3 };
    // A moved rest day inside a long holiday is a rest day; a makeup working
    // day on a weekend is a workday whose overrun is weekday overtime.
    expect(pay([dayOff(0, "restDay")], settings).actual.earnings).toBe(2000);
    expect(pay([dayOff(0, "holiday")], settings).actual.earnings).toBe(3000);
    expect(pay([workday(0, 2.5, { overtimeDayKind: "workday" })], settings).actual.earnings).toBe(1500);
  });
});

describe("a day priced at the salary and schedule of its own time (plan 030)", () => {
  const hour = 3_600_000;
  const dayMs = 24 * hour;
  type Day = Parameters<typeof summarizeRecordsActualAndForecast>[0]["days"][number];
  const day = (index: number, extra: Partial<Day> = {}): Day => ({
    actualKind: "scheduled",
    resolvedSegments: [{ startAtMs: index * dayMs + 9 * hour, endAtMs: index * dayMs + 17 * hour }],
    plannedSegments: [{ startAtMs: index * dayMs + 9 * hour, endAtMs: index * dayMs + 17 * hour }],
    overtimeSegments: [],
    observations: [],
    isActiveAnchor: false,
    ...extra,
  });
  const restDay = (index: number, extra: Partial<Day> = {}): Day => ({
    actualKind: "corrected",
    resolvedSegments: [],
    plannedSegments: [],
    overtimeSegments: [{ startAtMs: index * dayMs + 9 * hour, endAtMs: index * dayMs + 13 * hour }],
    overtimeDayKind: "restDay",
    observations: [],
    isActiveAnchor: false,
    ...extra,
  });

  it("leaves last month's pay alone after a raise", () => {
    const lastMonth = [day(0, { dailyPay: 800 }), day(1, { dailyPay: 800 })];
    const thisMonth = [day(40), day(41)];
    const at = (dailySalary: number) => summarizeRecordsActualAndForecast({
      dailySalary, asOfMs: 60 * dayMs, days: [...lastMonth, ...thisMonth],
    }).actual.earnings;
    expect(at(800)).toBe(3200);
    expect(at(1000)).toBe(1600 + 2000);
  });

  it("still re-prices last month's overtime when the settings change", () => {
    const lastMonth = [day(0, {
      dailyPay: 800,
      overtimeSegments: [{ startAtMs: 17 * hour, endAtMs: 19 * hour }],
    })];
    const at = (workday: number) => summarizeRecordsActualAndForecast({
      dailySalary: 1000, asOfMs: 60 * dayMs, days: lastMonth, overtimePay: { workday, restDay: 2, holiday: 3 },
    }).actual.earnings;
    expect(at(1)).toBe(1000);
    expect(at(0)).toBe(800);
    expect(at(1.5)).toBe(1100);
  });

  it("measures a day off against the usual day of its own schedule", () => {
    // Then: 8-hour days at 800. Now: 10-hour days at 1,000.
    const summary = (extra: Partial<Day>) => summarizeRecordsActualAndForecast({
      dailySalary: 1000, asOfMs: 60 * dayMs, normalPlannedMs: 10 * hour, days: [restDay(0, extra)],
    }).actual.earnings;
    expect(summary({})).toBe(400);
    expect(summary({ dailyPay: 800, normalPlannedMs: 8 * hour })).toBe(400);
    expect(summary({ dailyPay: 800 })).toBe(320);
    expect(summary({ normalPlannedMs: 8 * hour })).toBe(500);
  });

  it("needs no period-wide salary when every day brings its own, and hides the total when one has none", () => {
    const own = [day(0, { dailyPay: 800 }), day(1, { dailyPay: 0 })];
    expect(summarizeRecordsActualAndForecast({ dailySalary: null, asOfMs: 60 * dayMs, days: own }).actual.earnings).toBe(800);
    expect(summarizeRecordsActualAndForecast({ dailySalary: null, asOfMs: 60 * dayMs, days: [...own, day(2)] }).actual.earnings).toBeNull();
    expect(summarizeRecordsActualAndForecast({ dailySalary: null, asOfMs: 60 * dayMs, days: [] }).actual.earnings).toBeNull();
    // Not a daily pay: the period-wide rate applies.
    for (const invalid of [Number.NaN, -1, null]) {
      expect(summarizeRecordsActualAndForecast({
        dailySalary: 1000, asOfMs: 60 * dayMs, days: [day(0, { dailyPay: invalid })],
      }).actual.earnings).toBe(1000);
    }
  });

  it("uses a day's own pay under a monthly and an hourly period-wide salary too", () => {
    const monthly = summarizeRecordsActualAndForecast({
      dailySalary: null, asOfMs: 60 * dayMs, days: [day(0, { dailyPay: 800 })],
      salaryRules: { salaryAmount: "21000", salaryType: "monthly", workdays: [1, 2, 3, 4, 5], annualBonusMonths: 0 },
    });
    expect(monthly.actual.earnings).toBe(800);
    const hourly = summarizeRecordsActualAndForecast({
      dailySalary: null, hourlyRate: 200, asOfMs: 60 * dayMs, days: [day(0, { dailyPay: 800 }), day(1)],
    });
    expect(hourly.actual.earnings).toBe(800 + 1600);
  });
});

describe("regular pay stops at the planned length of the day (plan 030 §4A)", () => {
  const minute = 60_000;
  const t = (h: number, m = 0) => (h * 60 + m) * minute;
  type Day = Parameters<typeof summarizeRecordsActualAndForecast>[0]["days"][number];
  // 10:00–19:00 with lunch 13:00–14:30: 450 minutes.
  const planned = [{ startAtMs: t(10), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }];
  const day = (resolvedSegments: Day["resolvedSegments"], extra: Partial<Day> = {}): Day => ({
    actualKind: "corrected",
    resolvedSegments,
    plannedSegments: planned,
    overtimeSegments: [],
    observations: [],
    isActiveAnchor: false,
    ...extra,
  });
  const summary = (days: Day[], asOfMs = t(30), base: Partial<Parameters<typeof summarizeRecordsActualAndForecast>[0]> = {}) =>
    summarizeRecordsActualAndForecast({ dailySalary: 900, asOfMs, normalPlannedMs: 450 * minute, days, ...base });

  it("early and on time: the whole day, and the early minutes still count as hours", () => {
    const early = summary([day([{ startAtMs: t(9, 49), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }])]);
    expect(early.actual.earnings).toBe(900);
    expect(early.actual.hours * 60).toBeCloseTo(461, 9);
    expect(early.actualOvertimeHours).toBe(0);
  });

  it("the whole day moved earlier, lunch moved with it or not: the whole day", () => {
    const lunchMoved = summary([day([{ startAtMs: t(9), endAtMs: t(12) }, { startAtMs: t(13, 30), endAtMs: t(18) }])]);
    expect(lunchMoved.actual.earnings).toBe(900);
    const lunchKept = summary([day([{ startAtMs: t(9), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(18) }])]);
    expect(lunchKept.actual.earnings).toBe(900);
    expect(lunchKept.actual.hours * 60).toBeCloseTo(450, 9);
  });

  it("early and late with overtime: the whole day plus the overtime past the planned end only", () => {
    const days = (multiplier?: number) => [day(
      [{ startAtMs: t(9, 49), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }],
      { overtimeSegments: [{ startAtMs: t(19), endAtMs: t(19, 30) }], ...(multiplier === undefined ? {} : { overtimePayMultiplier: multiplier }) },
    )];
    expect(summary(days()).actual.earnings).toBeCloseTo(900 + 900 * 30 / 450, 9);
    expect(summary(days(2)).actual.earnings).toBeCloseTo(900 + 900 * 60 / 450, 9);
    expect(summary(days()).actualOvertimeHours).toBe(0.5);
  });

  it("lunch skipped, ended early, or a day corrected to longer hours: the whole day", () => {
    const skipped = summary([day([{ startAtMs: t(10), endAtMs: t(19) }])]);
    expect(skipped.actual.earnings).toBe(900);
    expect(skipped.actual.hours).toBe(9);
    const endedEarly = summary([day([{ startAtMs: t(10), endAtMs: t(13) }, { startAtMs: t(13, 30), endAtMs: t(19) }])]);
    expect(endedEarly.actual.earnings).toBe(900);
    const longer = summary([day([{ startAtMs: t(8), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(20) }])]);
    expect(longer.actual.earnings).toBe(900);
    expect(longer.actualOvertimeHours).toBe(0);
  });

  it("early and leaving early: a whole day (plan 030 §4A.1a)", () => {
    const short = summary([day([{ startAtMs: t(9, 49), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(18, 30) }])]);
    expect(short.actual.earnings).toBe(900);
    expect(short.actual.hours * 60).toBeCloseTo(431, 9);
  });

  it("a day off worked has no plan and no cap: every hour is overtime", () => {
    const restDay = summary([day([], {
      plannedSegments: [],
      overtimeSegments: [{ startAtMs: t(9, 49), endAtMs: t(19) }],
      overtimeDayKind: "restDay",
    })]);
    expect(restDay.actual.earnings).toBeCloseTo(900 * 551 / 450, 9);
    expect(restDay.actualOvertimeHours * 60).toBeCloseTo(551, 9);
  });

  it("every pay type pays an early day as a plain one", () => {
    const early = day([{ startAtMs: t(9, 49), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }], { dayKey: "2026-11-04" });
    const plain = day(planned, { dayKey: "2026-11-04" });
    const monthly = { salaryAmount: "21000", salaryType: "monthly" as const, workdays: [1, 2, 3, 4, 5], annualBonusMonths: 0 };
    for (const base of [{ dailySalary: 900 }, { dailySalary: null, hourlyRate: 120 }, { dailySalary: null, salaryRules: monthly }]) {
      const a = summary([early], t(30), base).actual.earnings;
      const b = summary([plain], t(30), base).actual.earnings;
      expect(a).not.toBeNull();
      expect(a).toBeCloseTo(b ?? NaN, 9);
    }
  });

  it("a running day stops adding pay once the scheduled length is worked", () => {
    const running = (asOf: number) => summary([day(
      [{ startAtMs: t(9, 49), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }],
      { isActiveAnchor: true },
    )], asOf);
    // 18:40: 441 minutes worked, 20 to come of which 9 are paid.
    expect(running(t(18, 40)).actual.earnings).toBeCloseTo(900 * 441 / 450, 9);
    expect(running(t(18, 40)).total.earnings).toBeCloseTo(900, 9);
    // 18:55: the cap was reached at 18:49; nothing more is paid.
    expect(running(t(18, 55)).actual.earnings).toBeCloseTo(900, 9);
    expect(running(t(18, 55)).forecast.earnings).toBe(0);
    expect(running(t(18, 55)).total.earnings).toBeCloseTo(900, 9);
  });

  it("a forecast row with longer hours than planned pays one day", () => {
    const forecast = summary([day([{ startAtMs: t(9), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }], { actualKind: null })], 0);
    expect(forecast.forecast.earnings).toBe(900);
    const half = summary([day([{ startAtMs: t(10), endAtMs: t(13) }], { actualKind: null })], 0);
    // Plan 030 §4A.1a: a shortened workday to come still pays a whole day.
    expect(half.forecast.earnings).toBe(900);
  });
});

describe("a workday pays a whole day, overtime on top (plan 030 §4A.1a)", () => {
  const minute = 60_000;
  const t = (h: number, m = 0) => (h * 60 + m) * minute;
  type Day = Parameters<typeof summarizeRecordsActualAndForecast>[0]["days"][number];
  type Params = Parameters<typeof summarizeRecordsActualAndForecast>[0];
  // 10:00–19:00 with lunch 13:00–14:30: 450 minutes, 900 a day (2 a minute).
  const planned = [{ startAtMs: t(10), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }];
  const late = [{ startAtMs: t(10, 15), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }];
  const threeHours = [{ startAtMs: t(19), endAtMs: t(22) }];
  const day = (extra: Partial<Day> = {}): Day => ({
    actualKind: "corrected",
    resolvedSegments: late,
    plannedSegments: planned,
    overtimeSegments: [],
    observations: [],
    isActiveAnchor: false,
    ...extra,
  });
  const summary = (days: Day[], asOfMs = t(30), base: Partial<Params> = {}) =>
    summarizeRecordsActualAndForecast({ dailySalary: 900, asOfMs, normalPlannedMs: 450 * minute, days, ...base });
  const earned = (extra: Partial<Day>, asOfMs?: number, base?: Partial<Params>) =>
    summary([day(extra)], asOfMs, base).actual.earnings;

  it("late in and three hours over: a whole day plus all three hours at the multiplier", () => {
    expect(earned({ overtimeSegments: threeHours, overtimePayMultiplier: 0 })).toBe(900);
    expect(earned({ overtimeSegments: threeHours, overtimePayMultiplier: 1 })).toBeCloseTo(900 + 360, 9);
    expect(earned({ overtimeSegments: threeHours, overtimePayMultiplier: 1.5 })).toBeCloseTo(900 + 540, 9);
    // Hours and overtime hours stay as worked.
    const result = summary([day({ overtimeSegments: threeHours, overtimePayMultiplier: 0 })]);
    expect(result.actual.hours * 60).toBeCloseTo(615, 9);
    expect(result.actualOvertimeHours).toBe(3);
  });

  it("late in, early out, early in: a whole day, never more", () => {
    expect(earned({ overtimePayMultiplier: 0 })).toBe(900);
    const leftEarly = [{ startAtMs: t(10), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(16) }];
    expect(earned({ resolvedSegments: leftEarly })).toBe(900);
    const early = [{ startAtMs: t(9, 30), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(19) }];
    for (const multiplier of [0, 1, 2]) {
      expect(earned({ resolvedSegments: early, overtimePayMultiplier: multiplier })).toBe(900);
    }
    // The same half hour declared as overtime is overtime.
    expect(earned({
      resolvedSegments: planned, overtimeSegments: [{ startAtMs: t(9, 30), endAtMs: t(10) }], overtimePayMultiplier: 1,
    })).toBeCloseTo(960, 9);
  });

  it("counted overtime hours are what is paid on top", () => {
    expect(earned({ overtimeSegments: threeHours, overtimeCountedMs: 10 * minute, overtimePayMultiplier: 1.5 }))
      .toBeCloseTo(900 + 1.5 * 20, 9);
  });

  it("a planned day nobody worked and no leave was logged for pays nothing", () => {
    const absent = summary([day({ actualKind: "observed", resolvedSegments: planned })]);
    expect(absent.actual).toEqual({ days: 0, hours: 0, earnings: 0 });
  });

  it("an hourly wage pays the hours as before", () => {
    const hourly = { dailySalary: null, hourlyRate: 120 };
    expect(earned({ overtimeSegments: threeHours, overtimePayMultiplier: 1.5 }, undefined, hourly))
      .toBeCloseTo(120 * (435 + 1.5 * 180) / 60, 9);
    expect(earned({}, undefined, hourly)).toBeCloseTo(120 * 435 / 60, 9);
    // A day priced at an hourly wage of its own time, likewise.
    expect(earned({ dailyPay: 900, paysHourly: true })).toBeCloseTo(900 * 435 / 450, 9);
    expect(earned({ dailyPay: 900 })).toBe(900);
  });

  it("logged leave pays a whole day, the other half worked or not, overtime on top", () => {
    const whole = summary([day({ resolvedSegments: [], regularPay: "paidLeave" })]);
    expect(whole.actual).toEqual({ days: 0, hours: 0, earnings: 900 });
    const morning = [{ startAtMs: t(10), endAtMs: t(13) }];
    const half = (resolvedSegments: Day["resolvedSegments"], extra: Partial<Day> = {}) =>
      summary([day({ resolvedSegments, regularPay: "paidLeave", ...extra })]).actual;
    expect(half(morning)).toEqual({ days: 1, hours: 3, earnings: 900 });
    expect(half([{ startAtMs: t(11), endAtMs: t(13) }]).earnings).toBe(900);
    expect(half([{ startAtMs: t(10), endAtMs: t(13) }, { startAtMs: t(14, 30), endAtMs: t(17) }]).earnings).toBe(900);
    expect(half(morning, { actualKind: "observed" })).toEqual({ days: 0, hours: 0, earnings: 900 });
    expect(half(morning, { overtimeSegments: [{ startAtMs: t(19), endAtMs: t(21) }], overtimePayMultiplier: 1.5 }).earnings)
      .toBeCloseTo(900 + 1.5 * 240, 9);
    // Leave still to come pays a whole day too.
    const ahead = summary([day({ actualKind: null, resolvedSegments: [], regularPay: "paidLeave" })], 0);
    expect(ahead.forecast).toEqual({ days: 0, hours: 0, earnings: 900 });
    // An hourly wage pays only the hours of a day of leave.
    expect(summary([day({ resolvedSegments: [], regularPay: "paidLeave" })], t(30), { dailySalary: null, hourlyRate: 120 })
      .actual.earnings).toBe(0);
  });

  it("a holiday or a day marked not working pays as worked, as before", () => {
    const asWorked = (extra: Partial<Day>) => earned({ regularPay: "asWorked", ...extra });
    // Worked 10:00–18:00 on a weekday holiday: 480 minutes, capped at the plan.
    expect(asWorked({ resolvedSegments: [{ startAtMs: t(10), endAtMs: t(18) }] })).toBe(900);
    expect(asWorked({ resolvedSegments: [{ startAtMs: t(10), endAtMs: t(12) }] })).toBeCloseTo(240, 9);
    expect(asWorked({ resolvedSegments: [], overtimeSegments: [{ startAtMs: t(19), endAtMs: t(21) }], overtimePayMultiplier: 2 }))
      .toBeCloseTo(480, 9);
    expect(summary([day({ regularPay: "asWorked", resolvedSegments: [] })]).actual.earnings).toBe(0);
  });

  it("a day with no plan is unchanged", () => {
    const restDay = summary([day({
      resolvedSegments: [], plannedSegments: [], overtimeSegments: [{ startAtMs: t(10), endAtMs: t(12) }],
      overtimeDayKind: "restDay", overtimePayMultiplier: 1.5,
    })]);
    expect(restDay.actual.earnings).toBeCloseTo(900 * 1.5 * 120 / 450, 9);
  });

  it("a running day started late ends on the whole day, overtime on top", () => {
    const running = (asOfMs: number) =>
      summary([day({ isActiveAnchor: true, overtimeSegments: threeHours, overtimePayMultiplier: 1 })], asOfMs);
    // 16:00: never below the time worked so far; the total is the whole day plus the overtime declared.
    expect(running(t(16)).actual.earnings ?? 0).toBeGreaterThanOrEqual(2 * 255);
    expect(running(t(16)).total.earnings).toBeCloseTo(900 + 360, 9);
    // 19:00, the end of the day's hours: the whole day is earned.
    expect(running(t(19)).actual.earnings).toBeCloseTo(900, 9);
    expect(running(t(19)).total.earnings).toBeCloseTo(900 + 360, 9);
    expect(running(t(20)).actual.earnings).toBeCloseTo(900 + 120, 9);
  });
});
