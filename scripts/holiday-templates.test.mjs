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

it("matches the lunar dates of Spring Festival, Dragon Boat and Mid-Autumn computed independently", () => {
  const statutory = new Set(dataset().regions.CN.statutoryDays);
  const format = new Intl.DateTimeFormat("en-u-ca-chinese", { month: "numeric", day: "numeric", timeZone: "UTC" });
  const lunar = (time) => {
    const parts = format.formatToParts(new Date(time));
    return `${parts.find(({ type }) => type === "month").value}/${parts.find(({ type }) => type === "day").value}`;
  };
  const code = (time) => { const d = new Date(time); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
  const find = (year, target) => {
    for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += 86_400_000) if (lunar(time) === target) return time;
    throw new Error(`no ${target} in ${year}`);
  };
  for (let year = 2008; year <= 2027; year += 1) {
    const first = find(year, "1/1");
    expect(statutory.has(code(first)), `Spring Festival ${year}`).toBe(true);
    expect(statutory.has(code(first - 86_400_000)), `New Year's Eve ${year}`).toBe(year <= 2013 || year >= 2025);
    expect(statutory.has(code(first + 2 * 86_400_000)), `third day ${year}`).toBe(year >= 2014);
    expect(statutory.has(code(find(year, "5/5"))), `Dragon Boat ${year}`).toBe(true);
    expect(statutory.has(code(find(year, "8/15"))), `Mid-Autumn ${year}`).toBe(true);
  }
});

it("keeps the per-region Web files free of the statutory list, which only the native apps read", () => {
  expect(JSON.parse(desktopHolidayFiles().get("CN.json"))).not.toHaveProperty("statutoryDays");
  expect(staleDesktopHolidayFiles()).toEqual([]);
});
