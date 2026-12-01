import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { desktopHolidayFiles, staleDesktopHolidayFiles } from "./generate-desktop-holidays.mjs";

const dataset = () => JSON.parse(readFileSync("data/holidays/HolidayTemplates.json", "utf8"));
const chinaYear = (data, year) => data.regions.CN.days.filter(([date]) => Math.trunc(date / 10000) === year)
  .map(([date, work, name]) => [date, work, data.names[name]["zh-CN"]]);

it("ships the pinned, complete holiday dataset and licenses without network generation", () => {
  const output = execFileSync(process.execPath, ["scripts/check-holiday-templates.mjs"], { encoding: "utf8" });
  expect(output).toContain("Holiday templates OK: 249 regions");
});

it("shows Brazilian holidays in Portuguese when the source uses a regional locale", () => {
  const dataset = JSON.parse(readFileSync("data/holidays/HolidayTemplates.json", "utf8"));
  const independenceDay = dataset.regions.BR.days.find(([date]) => date === 20260907);
  expect(independenceDay[1]).toBe(0);
  expect(dataset.names[independenceDay[2]].pt).toBe("Independência do Brasil");
});

it("ships exactly the official 2027 calendar, with 29 days off and five makeup days", () => {
  const data = dataset();
  const range = (first, last, name) => Array.from({ length: last - first + 1 }, (_, offset) => [first + offset, 0, name]);
  const expected = [
    ...range(20270101, 20270103, "元旦"),
    ...range(20270205, 20270213, "春节"),
    ...range(20270403, 20270405, "清明节"),
    ...range(20270501, 20270505, "劳动节"),
    [20270609, 0, "端午节"], [20270915, 0, "中秋节"],
    ...range(20271001, 20271007, "国庆节"),
    [20270131, 1, "春节"], [20270214, 1, "春节"], [20270508, 1, "劳动节"],
    [20270926, 1, "国庆节"], [20271009, 1, "国庆节"],
  ].sort(([a], [b]) => a - b);
  expect(chinaYear(data, 2027)).toEqual(expected);
  expect(expected).toHaveLength(34);
  expect(expected.filter(([, work]) => work === 0)).toHaveLength(29);
  expect(expected.filter(([, work]) => work === 1)).toHaveLength(5);
  expect(data.regions.CN).toMatchObject({ coveredFromYear: 2007, coveredThroughYear: 2027 });
  expect(data.regions.CN).not.toHaveProperty("estimatedYears");
  expect(Object.values(data.regions).filter((region) => region.estimatedYears)).toHaveLength(0);
});

it("keeps every confirmed 2026 date, workday flag and name unchanged", () => {
  const canonical = JSON.stringify(chinaYear(dataset(), 2026));
  // Canonical rows before introducing the 2027 prediction.
  expect(createHash("sha256").update(canonical).digest("hex")).toBe("5131c0e44359e2f2911147f91cf553178c56bf3f521371533f3f38c9c70bfae3");
});

it("exports official coverage without estimate metadata and preserves unchanged upstream region revisions", () => {
  const data = dataset();
  const files = desktopHolidayFiles();
  const cn = JSON.parse(files.get("CN.json"));
  const index = JSON.parse(files.get("index.json"));
  expect(cn).not.toHaveProperty("estimatedYears");
  expect(index).not.toHaveProperty("estimatedYears");
  expect(cn.datasetVersion).toBe(data.datasetVersion);
  expect(index.datasetVersion).toBe(data.datasetVersion);
  expect(JSON.parse(files.get("US.json")).datasetVersion).toBe(data.baseDatasetVersion);
  expect(JSON.parse(files.get("US.json"))).not.toHaveProperty("estimatedYears");
  expect(staleDesktopHolidayFiles(files)).toEqual([]);
});

it("uses reviewed official data before predictions and removes estimated metadata automatically", () => {
  const output = execFileSync("python3", ["-c", `
import importlib.util, json, pathlib, tempfile
spec = importlib.util.spec_from_file_location("generator", "scripts/generate-holiday-templates.py")
generator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(generator)
generator.CN_YEARS = range(2027, 2028)
lock = json.loads(pathlib.Path("scripts/holiday-template-sources.json").read_text())
predictions = generator.load_predictions(lock)
with tempfile.TemporaryDirectory() as directory:
    source = pathlib.Path(directory)
    path = source / "2027.json"
    path.write_text(json.dumps({"papers": [], "days": []}))
    rows, estimated = generator.load_china(source, predictions)
    assert len(rows) == 34 and estimated == [2027]
    assert generator.compact({"CN": rows}, "fixture", {"CN": estimated})["regions"]["CN"]["estimatedYears"] == [2027]
    path.write_text(json.dumps({"papers": ["reviewed-official-announcement"], "days": [{"date": "2027-10-01", "name": "国庆节", "isOffDay": True}]}))
    rows, estimated = generator.load_china(source, predictions)
    assert [row[0] for row in rows] == [20271001] and estimated == []
    region = generator.compact({"CN": rows}, "official-fixture", {"CN": estimated})["regions"]["CN"]
    assert "estimatedYears" not in region
    assert region["coveredFromYear"] == 2027 and region["coveredThroughYear"] == 2027
    path.write_text(json.dumps({"papers": [], "days": []}))
    assert generator.load_china(source) == ([], [])
    region = generator.compact({"CN": rows}, "fixture", None, None, {"CN": [20271001]})["regions"]["CN"]
    assert list(region) == ["coveredFromYear", "coveredThroughYear", "days", "statutoryDays"] and region["statutoryDays"] == [20271001]
    assert "statutoryDays" not in generator.compact({"CN": rows}, "fixture")["regions"]["CN"]
    path.write_text(json.dumps({"papers": ["announcement-without-days"], "days": []}))
    try:
        generator.load_china(source, predictions)
        raise AssertionError("partial official data must not silently use predictions")
    except ValueError:
        pass
print("official precedence and metadata removal verified")
`], { encoding: "utf8" });
  expect(output).toContain("official precedence and metadata removal verified");
});

it("marks only the dates the regulation names as China's statutory holidays", () => {
  const data = dataset();
  const statutory = new Set(data.regions.CN.statutoryDays);
  const year = (value) => [...statutory].filter((date) => Math.trunc(date / 10000) === value);
  // National Day 2026: 1-3 October are statutory; 4-7 are rest days moved next to them.
  expect(year(2026).filter((date) => date >= 20261001)).toEqual([20261001, 20261002, 20261003]);
  expect(chinaYear(data, 2026).filter(([date, work]) => date >= 20261001 && work === 0)).toHaveLength(7);
  // 11 days through 2024; 13 from 2025 (New Year's Eve and 2 May were added).
  expect(year(2024)).toHaveLength(11);
  expect(year(2025)).toHaveLength(13);
  expect(year(2025)).toEqual(expect.arrayContaining([20250128, 20250502]));
  expect(statutory.has(20240209)).toBe(false); // New Year's Eve 2024 was not statutory
  expect(statutory.has(20130209)).toBe(true); // it was from 2008 through 2013
  // 2007 still followed the 1999 regulation: three days in May, no Qingming.
  expect(year(2007)).toEqual([20070101, 20070218, 20070219, 20070220, 20070501, 20070502, 20070503, 20071001, 20071002, 20071003]);
  // A makeup working day is never statutory, and no other region carries the list.
  const makeup = new Set(data.regions.CN.days.filter(([, work]) => work === 1).map(([date]) => date));
  expect([...statutory].some((date) => makeup.has(date))).toBe(false);
  expect(Object.entries(data.regions).filter(([, region]) => region.statutoryDays).map(([code]) => code)).toEqual(["CN"]);
});

// The first day of the lunar year, Dragon Boat and Mid-Autumn, written out
// rather than computed. A computed lunar calendar is not an independent check:
// `Intl`'s Chinese calendar puts the first day of 2027 on 7 February, a day
// late (the new moon falls minutes before midnight in Beijing on the 6th),
// and a list built with it carried the same mistake.
const LUNAR = {
  2007: [20070218], 2008: [20080207, 20080608, 20080914], 2009: [20090126, 20090528, 20091003],
  2010: [20100214, 20100616, 20100922], 2011: [20110203, 20110606, 20110912], 2012: [20120123, 20120623, 20120930],
  2013: [20130210, 20130612, 20130919], 2014: [20140131, 20140602, 20140908], 2015: [20150219, 20150620, 20150927],
  2016: [20160208, 20160609, 20160915], 2017: [20170128, 20170530, 20171004], 2018: [20180216, 20180618, 20180924],
  2019: [20190205, 20190607, 20190913], 2020: [20200125, 20200625, 20201001], 2021: [20210212, 20210614, 20210921],
  2022: [20220201, 20220603, 20220910], 2023: [20230122, 20230622, 20230929], 2024: [20240210, 20240610, 20240917],
  2025: [20250129, 20250531, 20251006], 2026: [20260217, 20260619, 20260925], 2027: [20270206, 20270609, 20270915],
};
const civil = (code) => Date.UTC(Math.trunc(code / 10000), Math.trunc(code / 100) % 100 - 1, code % 100);
const shifted = (code, days) => {
  const date = new Date(civil(code) + days * 86_400_000);
  return date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
};

it("lists each year's statutory days exactly as the regulation in force that year names them", () => {
  const data = dataset();
  const listed = (year) => data.regions.CN.statutoryDays.filter((date) => Math.trunc(date / 10000) === year);
  for (let year = 2007; year <= 2027; year += 1) {
    const [first, dragonBoat, midAutumn] = LUNAR[year];
    // Spring Festival: the first three days through 2007 and from 2014; the
    // eve and two days from 2008 through 2013; the eve and three days from 2025.
    const spring = year <= 2007 || (year >= 2014 && year <= 2024) ? [0, 1, 2]
      : year <= 2013 ? [-1, 0, 1] : [-1, 0, 1, 2];
    // Qingming by the solar-term formula for this century.
    const yy = year % 100;
    const qingming = year * 10000 + 400 + Math.floor(yy * 0.2422 + 4.81) - Math.floor(yy / 4);
    const expected = new Set([
      year * 10000 + 101,
      ...spring.map((offset) => shifted(first, offset)),
      ...(year <= 2007 ? [501, 502, 503] : year >= 2025 ? [501, 502] : [501]).map((day) => year * 10000 + day),
      ...(year <= 2007 ? [] : [qingming, dragonBoat, midAutumn]),
      ...[1001, 1002, 1003].map((day) => year * 10000 + day),
    ]);
    expect(listed(year), `${year}`).toEqual([...expected].sort((a, b) => a - b));
  }
});

it("has the Spring Festival days of the years with a published notice, the 2027 eve on 5 February included", () => {
  const statutory = new Set(dataset().regions.CN.statutoryDays);
  const spring = (year) => [...statutory].filter((date) => date > year * 10000 + 110 && date < year * 10000 + 301);
  expect(spring(2025)).toEqual([20250128, 20250129, 20250130, 20250131]);
  expect(spring(2026)).toEqual([20260216, 20260217, 20260218, 20260219]);
  // The 2027 notice: off from 5 February (New Year's Eve, a Friday) to the 13th.
  expect(spring(2027)).toEqual([20270205, 20270206, 20270207, 20270208]);
  expect(statutory.has(20270209)).toBe(false);
});

it("keeps every statutory festival inside the days off its own notice gives it", () => {
  const data = dataset();
  const rows = new Map(data.regions.CN.days.map(([date, work, name]) => [date, [work, data.names[name]["zh-CN"]]]));
  const named = (date, word) => rows.get(date)?.[0] === 0 && rows.get(date)[1].includes(word);
  for (let year = 2008; year <= 2027; year += 1) {
    const [first, dragonBoat, midAutumn] = LUNAR[year];
    expect(named(first, "春节"), `first day ${year}`).toBe(true);
    expect(named(dragonBoat, "端午"), `Dragon Boat ${year}`).toBe(true);
    expect(named(midAutumn, "中秋"), `Mid-Autumn ${year}`).toBe(true);
    // From 2025 the eve is statutory, so the notice must give it off: the
    // check a list one day late fails (9 February 2027 is off, but the eve it
    // would imply, 6 February, is the first day itself).
    if (year >= 2025) expect(named(shifted(first, -1), "春节"), `eve ${year}`).toBe(true);
  }
  // The day before the first statutory Spring Festival day is never a day off
  // of the same block from 2025 unless it is a moved rest day, and the block
  // never starts after the eve.
  for (const year of [2025, 2026, 2027]) {
    const block = [...rows].filter(([date, [work, name]]) => Math.trunc(date / 10000) === year && work === 0 && name.includes("春节")).map(([date]) => date);
    expect(Math.min(...block), `block ${year}`).toBeLessThanOrEqual(shifted(LUNAR[year][0], -1));
  }
});

it("keeps the per-region Web files free of the statutory list, which only the native apps read", () => {
  expect(JSON.parse(desktopHolidayFiles().get("CN.json"))).not.toHaveProperty("statutoryDays");
  expect(staleDesktopHolidayFiles()).toEqual([]);
});
