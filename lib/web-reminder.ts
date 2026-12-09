/** The Web build's single "15 minutes left" reminder. Shared by the classic
 * Web page and other Web front ends, so both decide the same way. Keep the
 * lead time in step with the "reminder" copy in translation.json. */
export const WEB_REMINDER_LEAD_MS = 15 * 60 * 1000;

/** True once the shift end is within the lead time. Used when a run starts,
 * restores or gains overtime: a run that is already inside the window counts
 * as reminded, so opening the page never fires the reminder at once. */
export function isWithinWebReminderLead(endAtMs: number, nowMs: number): boolean {
  return endAtMs - nowMs <= WEB_REMINDER_LEAD_MS;
}

/** Whether this tick should send the reminder. Only an upper bound: a hidden
 * tab's timers are throttled to about once a minute or less, so a narrow
 * 14–15 minute window could be skipped entirely. `alreadyFired` keeps it to
 * one notification per run. */
export function shouldSendWebReminder({
  enabled,
  alreadyFired,
  endAtMs,
  nowMs,
}: {
  enabled: boolean;
  alreadyFired: boolean;
  endAtMs: number;
  nowMs: number;
}): boolean {
  return enabled && !alreadyFired && isWithinWebReminderLead(endAtMs, nowMs);
}
