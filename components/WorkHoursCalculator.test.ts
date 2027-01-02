import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getTranslations } from "@/lib/server/i18n";
import { WorkHoursCalculator } from "./WorkHoursCalculator";

// Search visitors and crawlers should see the same working example before
// hydration. The timer link must describe that example, even without a click.
async function renderCalculator(lang: string) {
  const copy = await getTranslations(lang, "calculator");
  const html = renderToStaticMarkup(createElement(WorkHoursCalculator, { lang, copy }));
  return { copy, html };
}

describe("work hours landing pages", () => {
  it.each([
    ["en", "0700-1530", "3:30 PM", "7:00 PM"],
    ["de", "0800-1630", "16:30", "19:00"],
  ])("renders the %s finish time and selectable 8-hour examples", async (lang, shift, finish, last) => {
    const { copy, html } = await renderCalculator(lang);
    expect(html).toContain(`>${copy.finishResult}</p>`);
    expect(html).toContain(`>${finish}</span>`);
    expect(html).toContain(`href="/${lang}?s=${shift}&amp;from=calculator"`);
    const table = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
    expect(table.match(/<button /g)).toHaveLength(12);
    expect(table).toContain(`>${last}</button>`);
    expect(table).toMatch(/aria-current="true"/);
    expect(html.indexOf("<table")).toBeLessThan(html.indexOf("<aside"));
  });

  it.each([
    ["it", "0900-1800"],
    ["id", "0800-1700"],
  ])("starts %s with paid daily and weekly hours", async (lang, shift) => {
    const { copy, html } = await renderCalculator(lang);
    expect(html).toContain(`>${copy.hoursResult}</p>`);
    expect(html).toContain(`>${copy.durationH.replace("{{hours}}", "8")}</span>`);
    expect(html).toContain(`>${copy.durationH.replace("{{hours}}", "40")}</dd>`);
    expect(html).toContain(`href="/${lang}?s=${shift}&amp;from=calculator"`);
    // The per-day week starts off, one switch away from the hours mode.
    expect(html).toContain(copy.varyDays);
    expect(html).toMatch(/role="switch" aria-checked="false"/);
    expect(html).not.toContain(copy.weekTotal);
    expect(html).not.toContain("<table");
  });

  it("leaves the original finish time flow in other locales", async () => {
    const { copy, html } = await renderCalculator("th");
    expect(html).toContain(`>${copy.finishResult}</p>`);
    expect(html).toContain('href="/th?s=0900-1800&amp;from=calculator"');
    expect(html).toContain('href="https://doneat.app/th?utm_source=off.rainif.com');
    expect(html).not.toContain("<table");
  });
});
