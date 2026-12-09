import {
  calculateTimelineProgress,
  getShiftEndAtMs,
  getShiftRemainingMs,
  getShiftStartAtMs,
  type ShiftBuildOptions,
  type ShiftTimeline,
} from "@/lib/countdown";
import { decodeShift, encodeShift, type Shift } from "@/lib/share";
import { buildWebCountdownStartShift } from "./web-countdown-start";

// 分享落地页的比较：两格都用 lib/countdown.ts 的有效工时规则，只是这里决定
// 「拿哪两个班次来比」。两格共用同一套班次选项，所以午休口径一定一致。
// 链接里只有上下班时间，没有对方的午休，因此两格都不扣午休，与 Web 版
// 打开分享链接时的倒数相同。
export const SHARE_COMPARE_OPTIONS: ShiftBuildOptions = {};

export function buildCompareTimeline(shift: Shift, now: Date): ShiftTimeline {
  return buildWebCountdownStartShift(shift.start, shift.end, now, SHARE_COMPARE_OPTIONS);
}

export type ShiftPhase = "before" | "running" | "done";

export interface CompareTile {
  shift: Shift;
  phase: ShiftPhase;
  remainingMs: number;
  /** 0–100, from calculateTimelineProgress. */
  progress: number;
  endAtMs: number;
}

export function compareTile(shift: Shift, nowMs: number): CompareTile {
  const timeline = buildCompareTimeline(shift, new Date(nowMs));
  const endAtMs = getShiftEndAtMs(timeline);
  const phase: ShiftPhase =
    nowMs >= endAtMs ? "done" : nowMs < getShiftStartAtMs(timeline) ? "before" : "running";
  return {
    shift,
    phase,
    remainingMs: getShiftRemainingMs(timeline, nowMs),
    progress: calculateTimelineProgress(timeline, nowMs),
    endAtMs,
  };
}

export type CompareOutcome = "later" | "earlier" | "same";

export interface ShareComparison {
  /** The person who opened the link (`vs` on a reply, the picked time otherwise). */
  mine: CompareTile;
  theirs: CompareTile;
  outcome: CompareOutcome;
  /** Whole minutes between the two clock-out times, never negative. */
  minutes: number;
}

/** Compares two shifts on the same clock: positive minutes mean I leave later. */
export function compareShifts(mine: Shift, theirs: Shift, nowMs: number): ShareComparison {
  const m = compareTile(mine, nowMs);
  const th = compareTile(theirs, nowMs);
  const diff = Math.round((m.endAtMs - th.endAtMs) / 60_000);
  return {
    mine: m,
    theirs: th,
    outcome: diff > 0 ? "later" : diff < 0 ? "earlier" : "same",
    minutes: Math.abs(diff),
  };
}

function toClock(minutes: number): string {
  const day = 24 * 60;
  const m = ((minutes % day) + day) % day;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function toMinutes(clock: string): number {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
}

/**
 * The five clock-out choices offered to the visitor. While the sharer is still
 * working they sit around the sharer's end (−1 h, −30, same, +30, +1 h); once
 * the sharer is done they start at the next half hour from now. A choice that
 * would make a zero-length shift with the start is skipped.
 */
export function shareEndChoices(theirs: Shift, start: string, nowMs: number, theirsDone: boolean): string[] {
  let offsets: number[];
  let base: number;
  if (theirsDone) {
    const now = new Date(nowMs);
    const minutes = now.getHours() * 60 + now.getMinutes();
    base = Math.floor(minutes / 30) * 30 + 30;
    offsets = [0, 30, 60, 90, 150, 180];
  } else {
    base = toMinutes(theirs.end);
    offsets = [-60, -30, 0, 30, 60, 90];
  }
  const choices = offsets
    .map((offset) => toClock(base + offset))
    .filter((end) => decodeShift(encodeShift({ start, end })) !== null);
  return choices.slice(0, 5);
}

/** "2:18:07" style countdown text, the same shape the shared tile shows. */
export function formatHms(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** "2:18": hours and minutes left, for the smaller comparison tiles. */
export function formatHm(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60_000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
