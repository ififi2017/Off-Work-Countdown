import { describe, expect, it } from "vitest";
import {
  WEB_REMINDER_LEAD_MS,
  isWithinWebReminderLead,
  shouldSendWebReminder,
} from "./web-reminder";

const end = Date.UTC(2026, 11, 9, 10, 0, 0);

describe("isWithinWebReminderLead", () => {
  it("is false before the lead time and true from it on", () => {
    expect(isWithinWebReminderLead(end, end - WEB_REMINDER_LEAD_MS - 1)).toBe(false);
    expect(isWithinWebReminderLead(end, end - WEB_REMINDER_LEAD_MS)).toBe(true);
    expect(isWithinWebReminderLead(end, end - 60_000)).toBe(true);
    expect(isWithinWebReminderLead(end, end + 60_000)).toBe(true);
  });
});

describe("shouldSendWebReminder", () => {
  const inside = { endAtMs: end, nowMs: end - 10 * 60_000 };

  it("sends once inside the window when enabled", () => {
    expect(shouldSendWebReminder({ ...inside, enabled: true, alreadyFired: false })).toBe(true);
  });

  it("does not send when off, already sent, or still early", () => {
    expect(shouldSendWebReminder({ ...inside, enabled: false, alreadyFired: false })).toBe(false);
    expect(shouldSendWebReminder({ ...inside, enabled: true, alreadyFired: true })).toBe(false);
    expect(
      shouldSendWebReminder({ enabled: true, alreadyFired: false, endAtMs: end, nowMs: end - 20 * 60_000 }),
    ).toBe(false);
  });

  it("still sends after a throttled tick skipped past the 14-minute mark", () => {
    expect(
      shouldSendWebReminder({ enabled: true, alreadyFired: false, endAtMs: end, nowMs: end - 3 * 60_000 }),
    ).toBe(true);
  });
});
