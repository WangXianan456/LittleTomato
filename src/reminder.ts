import {
  followUpReminderTemplates,
  reminderActionLines,
  reminderTemplates,
  snoozeLines,
} from "./lines.ts";
export type ReminderPhase = "focus" | "short_break" | "long_break";
export type ReminderSnapshot = {
  eventId: string;
  phase: ReminderPhase;
  completedAtMs: number;
  status: "pending" | "snoozed";
  snoozeUntilMs: number | null;
  minutesRemaining: number | null;
  delivery: "visible" | "notification" | "cached";
  /** 0 = 还没投递过，1 = 第一次投递，2 及以上 = 追加的温和提醒。 */
  attempts?: number;
};
export type ReminderActionId = "next" | "skip" | "snooze" | "dismiss";
export type ReminderAction = { id: ReminderActionId; label: string };
export const snoozeOptions: readonly number[] = [5, 10, 15];
export function reminderMessage(reminder: ReminderSnapshot, characterName: string) {
  const templates = (reminder.attempts ?? 0) >= 2 ? followUpReminderTemplates : reminderTemplates;
  return (templates[reminder.phase] ?? templates.focus)(characterName);
}
export function reminderActions(reminder: ReminderSnapshot): ReminderAction[] {
  const actions: ReminderAction[] = reminder.phase === "focus"
    ? [{ id: "next", label: reminderActionLines.rest }, { id: "snooze", label: reminderActionLines.snooze }, { id: "skip", label: reminderActionLines.skipBreak }]
    : [{ id: "next", label: reminderActionLines.focus }, { id: "snooze", label: reminderActionLines.snooze }];
  actions.push({ id: "dismiss", label: reminderActionLines.dismiss });
  return actions;
}
export function snoozeSummary(reminder: ReminderSnapshot) {
  if (reminder.status !== "snoozed") return null;
  const remaining = reminder.minutesRemaining;
  if (typeof remaining !== "number" || !Number.isFinite(remaining)) return null;
  const minutes = Math.max(0, Math.ceil(remaining));
  return minutes > 0 ? snoozeLines.remaining(minutes) : snoozeLines.soon;
}
