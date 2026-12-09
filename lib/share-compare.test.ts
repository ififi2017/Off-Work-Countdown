import { describe, expect, it } from "vitest";
import { compareShifts, compareTile, formatHm, formatHms, shareEndChoices } from "./share-compare";

const at = (h: number, m = 0, s = 0) => new Date(2026, 10, 25, h, m, s).getTime();
const theirs = { start: "09:00", end: "18:00" };

describe("share comparison", () => {
  it("reports a later clock-out in whole minutes", () => {
    const c = compareShifts({ start: "09:00", end: "18:30" }, theirs, at(15, 41, 53));
    expect(c.outcome).toBe("later");
    expect(c.minutes).toBe(30);
    expect(c.mine.remainingMs).toBe(at(18, 30) - at(15, 41, 53));
  });

  it("reports an earlier and an equal clock-out", () => {
    expect(compareShifts({ start: "09:00", end: "17:00" }, theirs, at(15)).outcome).toBe("earlier");
    expect(compareShifts({ start: "09:00", end: "17:00" }, theirs, at(15)).minutes).toBe(60);
    const same = compareShifts(theirs, theirs, at(15));
    expect(same.outcome).toBe("same");
    expect(same.minutes).toBe(0);
  });

  it("uses the shared timeline progress for both tiles", () => {
    const tile = compareTile(theirs, at(13, 30));
    expect(tile.phase).toBe("running");
    expect(tile.progress).toBeCloseTo(50);
    expect(compareTile(theirs, at(19)).phase).toBe("done");
    expect(compareTile(theirs, at(19)).progress).toBe(100);
  });
});

describe("shareEndChoices", () => {
  it("centres on the sharer's clock-out while they are working", () => {
    expect(shareEndChoices(theirs, "09:00", at(15), false)).toEqual(["17:00", "17:30", "18:00", "18:30", "19:00"]);
  });

  it("starts from the next half hour once the sharer is done", () => {
    expect(shareEndChoices(theirs, "09:00", at(18, 12), true)).toEqual(["18:30", "19:00", "19:30", "20:00", "21:00"]);
  });

  it("wraps past midnight and skips a zero-length shift", () => {
    expect(shareEndChoices({ start: "22:00", end: "00:30" }, "22:00", at(23), false)).toEqual([
      "23:30",
      "00:00",
      "00:30",
      "01:00",
      "01:30",
    ]);
    expect(shareEndChoices({ start: "17:00", end: "18:00" }, "17:00", at(15), false)).toEqual([
      "17:30",
      "18:00",
      "18:30",
      "19:00",
      "19:30",
    ]);
  });
});

describe("countdown text", () => {
  it("formats hours, minutes and seconds", () => {
    expect(formatHms(2 * 3600_000 + 18 * 60_000 + 7_000)).toBe("2:18:07");
    expect(formatHm(2 * 3600_000 + 18 * 60_000 + 59_000)).toBe("2:18");
    expect(formatHms(-5)).toBe("0:00:00");
  });
});
