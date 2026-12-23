import test from "node:test";
import assert from "node:assert/strict";
import { reminderActions, reminderMessage, snoozeOptions, snoozeSummary } from "../src/reminder.ts";

function reminder(overrides = {}) {
  return { eventId: "evt-1", phase: "focus", completedAtMs: 0, status: "pending", snoozeUntilMs: null, minutesRemaining: null, delivery: "visible", ...overrides };
}

test("a finished focus phase leads to a break, a finished break leads back to focus without skip", () => {
  const focus = reminderActions(reminder({ phase: "focus" }));
  assert.deepEqual(focus.map(item => item.id), ["next", "snooze", "skip", "dismiss"]);
  assert.equal(focus.find(item => item.id === "next")?.label, "休息");
  for (const phase of ["short_break", "long_break"]) {
    const actions = reminderActions(reminder({ phase }));
    const ids = actions.map(item => item.id);
    assert.ok(!ids.includes("skip"));
    assert.deepEqual(ids, ["next", "snooze", "dismiss"]);
    assert.equal(actions.find(item => item.id === "next")?.label, "专注");
  }
});

test("snooze only offers the agreed short delays", () => {
  assert.deepEqual(snoozeOptions, [5, 10, 15]);
  for (const minutes of [5, 10, 15]) assert.ok(snoozeOptions.includes(minutes));
});

test("the snooze summary appears only while snoozed and stays readable at the edges", () => {
  assert.equal(snoozeSummary(reminder({ status: "pending", minutesRemaining: null })), null);
  assert.equal(snoozeSummary(reminder({ status: "pending", minutesRemaining: 8 })), null);
  assert.equal(snoozeSummary(reminder({ status: "snoozed", snoozeUntilMs: 1, minutesRemaining: 8 })), "还有 8 分钟");
  assert.equal(snoozeSummary(reminder({ status: "snoozed", snoozeUntilMs: 1, minutesRemaining: 1 })), "还有 1 分钟");
  // The backend rounds up, so a fraction of a minute still counts as a whole one.
  assert.equal(snoozeSummary(reminder({ status: "snoozed", snoozeUntilMs: 1, minutesRemaining: 7.2 })), "还有 8 分钟");
  assert.equal(snoozeSummary(reminder({ status: "snoozed", snoozeUntilMs: 1, minutesRemaining: 0 })), "马上提醒你");
  assert.equal(snoozeSummary(reminder({ status: "snoozed", snoozeUntilMs: 1, minutesRemaining: -3 })), "马上提醒你");
  for (const minutesRemaining of [0, -3, 0.2, 1440, Number.MAX_SAFE_INTEGER, Number.MAX_VALUE, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN, null]) {
    const summary = snoozeSummary(reminder({ status: "snoozed", snoozeUntilMs: 1, minutesRemaining }));
    assert.ok(summary === null || (typeof summary === "string" && summary.length > 0), `unexpected summary for ${minutesRemaining}`);
  }
});

test("every phase speaks to the user and names the companion", () => {
  for (const phase of ["focus", "short_break", "long_break"]) {
    const message = reminderMessage(reminder({ phase }), "小番茄");
    assert.ok(message.length > 0 && message.length <= 40);
    assert.ok(message.includes("小番茄"));
  }
  assert.match(reminderMessage(reminder({ phase: "focus" }), "蜜桃桃"), /休息/);
  assert.match(reminderMessage(reminder({ phase: "short_break" }), "蜜桃桃"), /专注/);
  assert.match(reminderMessage(reminder({ phase: "long_break" }), "蜜桃桃"), /专注/);
});

test("a follow-up nudge is worded differently but just as short", () => {
  for (const phase of ["focus", "short_break", "long_break"]) {
    const first = reminderMessage(reminder({ phase, attempts: 1 }), "小番茄");
    const again = reminderMessage(reminder({ phase, attempts: 2 }), "小番茄");
    assert.notEqual(first, again, `${phase} should not repeat the first sentence`);
    assert.ok(again.length > 0 && again.length <= 40);
    assert.ok(again.includes("小番茄"));
    // The budget stops at the second follow-up, so later attempts read the same.
    assert.equal(again, reminderMessage(reminder({ phase, attempts: 3 }), "小番茄"));
  }
});
