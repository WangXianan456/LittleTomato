import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AMBIENT_COOLDOWN_MS,
  AMBIENT_IDLE_RETURN_MS,
  AMBIENT_MILESTONES,
  AMBIENT_PRIORITY,
  AMBIENT_TIME_OF_DAY_BOUNDARIES,
  classifyAmbientTime,
  evaluateAmbient,
} from "../src/ambient.ts";

const HOUR_MS = 60 * 60 * 1000;

/** Local Date constructor: the test never depends on the machine's timezone. */
function localTime(hour, minute = 0, second = 0, millisecond = 0, day = 15) {
  return new Date(2026, 0, day, hour, minute, second, millisecond);
}

function input(overrides = {}) {
  return {
    now: localTime(9),
    mode: "idle_companion",
    suppressed: false,
    focusCount: 0,
    breakCount: 0,
    lastFocusCompletedAt: null,
    lastReactionAt: null,
    seenReactionKeys: [],
    ...overrides,
  };
}

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test("rule constants and the cumulative milestone table are exported and frozen", () => {
  assert.equal(AMBIENT_COOLDOWN_MS, 30 * 60 * 1000);
  assert.equal(AMBIENT_IDLE_RETURN_MS, 24 * HOUR_MS);
  assert.deepEqual(AMBIENT_TIME_OF_DAY_BOUNDARIES, {
    morning: { startHour: 5, endHour: 12 },
    noon: { startHour: 12, endHour: 18 },
    evening: { startHour: 18, endHour: 23 },
    late_night: { startHour: 23, endHour: 5 },
  });
  assert.ok(Object.isFrozen(AMBIENT_TIME_OF_DAY_BOUNDARIES));
  assert.ok(Object.isFrozen(AMBIENT_MILESTONES));
  assert.equal(new Set(AMBIENT_MILESTONES.map((milestone) => milestone.id)).size, AMBIENT_MILESTONES.length);

  for (const counter of ["focus", "break"]) {
    const milestones = AMBIENT_MILESTONES.filter((milestone) => milestone.counter === counter);
    assert.deepEqual(milestones.map((milestone) => milestone.threshold), [1, 10, 50, 100]);
    for (const milestone of milestones) {
      assert.ok(milestone.priority > AMBIENT_PRIORITY.idle_return);
      assert.ok(milestone.priority > AMBIENT_PRIORITY.time_of_day);
    }
  }
  assert.equal(new Set(AMBIENT_MILESTONES.map((milestone) => milestone.priority)).size, AMBIENT_MILESTONES.length);
});

test("local time-of-day boundaries use half-open hour windows", () => {
  const cases = [
    [0, 0, "late_night", "time_of_day_late_night"],
    [4, 59, "late_night", "time_of_day_late_night"],
    [5, 0, "morning", "time_of_day_morning"],
    [11, 59, "morning", "time_of_day_morning"],
    [12, 0, "noon", "time_of_day_noon"],
    [17, 59, "noon", "time_of_day_noon"],
    [18, 0, "evening", "time_of_day_evening"],
    [22, 59, "evening", "time_of_day_evening"],
    [23, 0, "late_night", "time_of_day_late_night"],
    [23, 59, "late_night", "time_of_day_late_night"],
  ];

  for (const [hour, minute, period, id] of cases) {
    const now = localTime(hour, minute);
    assert.equal(classifyAmbientTime(now), period, `classify ${hour}:${minute}`);
    const reaction = evaluateAmbient(input({ now }));
    assert.deepEqual(reaction, {
      id,
      kind: "time_of_day",
      priority: AMBIENT_PRIORITY.time_of_day,
      dedupeKey: `${id}:2026-01-15`,
      reason: `local_time:${period}`,
    });
    assert.doesNotMatch(JSON.stringify(reaction), /[\u4e00-\u9fff]/, "reaction strings are not user-facing copy");
  }
});

test("time-of-day reactions dedupe by local date and return again on the next day", () => {
  const first = evaluateAmbient(input({ now: localTime(9) }));
  assert.equal(first.id, "time_of_day_morning");
  assert.equal(first.dedupeKey, "time_of_day_morning:2026-01-15");

  // The date-scoped dedupeKey is what callers persist and pass back.
  assert.equal(evaluateAmbient(input({ now: localTime(10), seenReactionKeys: [first.dedupeKey] })), null);

  const nextDay = evaluateAmbient(input({ now: localTime(9, 0, 0, 0, 16), seenReactionKeys: [first.dedupeKey] }));
  assert.equal(nextDay.id, "time_of_day_morning");
  assert.equal(nextDay.dedupeKey, "time_of_day_morning:2026-01-16");
});

test("the late-night window is keyed by the local calendar date of the instant", () => {
  const lateEvening = evaluateAmbient(input({ now: localTime(23, 30) }));
  assert.equal(lateEvening.id, "time_of_day_late_night");
  assert.equal(lateEvening.dedupeKey, "time_of_day_late_night:2026-01-15");

  const afterMidnight = evaluateAmbient(input({
    now: localTime(0, 30, 0, 0, 16),
    seenReactionKeys: [lateEvening.dedupeKey],
  }));
  assert.equal(afterMidnight.id, "time_of_day_late_night");
  assert.equal(afterMidnight.dedupeKey, "time_of_day_late_night:2026-01-16");
});

test("cumulative focus and break milestones fire exactly at 1, 10, 50 and 100", () => {
  for (const milestone of AMBIENT_MILESTONES) {
    const countKey = milestone.counter === "focus" ? "focusCount" : "breakCount";
    const reaction = evaluateAmbient(input({
      mode: "rest_interactive",
      [countKey]: milestone.threshold,
    }));
    assert.deepEqual(reaction, {
      id: milestone.id,
      kind: "milestone",
      priority: milestone.priority,
      dedupeKey: milestone.id,
      reason: `cumulative_milestone:${milestone.counter}:${milestone.threshold}`,
    });
  }
});

test("a count below or above a milestone never triggers that milestone", () => {
  for (const milestone of AMBIENT_MILESTONES) {
    const countKey = milestone.counter === "focus" ? "focusCount" : "breakCount";
    for (const count of [milestone.threshold - 1, milestone.threshold + 1]) {
      const reaction = evaluateAmbient(input({
        mode: "rest_interactive",
        [countKey]: count,
      }));
      assert.equal(reaction, null, `${milestone.id} at count ${count}`);
    }
  }
});

test("a seen milestone key suppresses only that milestone and stays stable across days", () => {
  const first = evaluateAmbient(input({ mode: "rest_interactive", focusCount: 10 }));
  assert.equal(first.id, "milestone_focus_10");

  assert.equal(evaluateAmbient(input({
    mode: "rest_interactive",
    focusCount: 10,
    seenReactionKeys: [first.dedupeKey],
  })), null);
  assert.equal(evaluateAmbient(input({
    mode: "rest_interactive",
    focusCount: 10,
    seenReactionKeys: [first.id],
  })), null);
  assert.equal(evaluateAmbient(input({
    mode: "rest_interactive",
    now: localTime(9, 0, 0, 0, 16),
    focusCount: 10,
    seenReactionKeys: [first.dedupeKey],
  })), null);

  const next = evaluateAmbient(input({
    mode: "rest_interactive",
    focusCount: 50,
    seenReactionKeys: [first.dedupeKey],
  }));
  assert.equal(next.id, "milestone_focus_50");
});

test("a fresh history produces no milestone and the existing app can still get a time reaction", () => {
  // Omitted counts mean 0; without a last-focus timestamp there is no idle history either.
  const fresh = evaluateAmbient({ now: localTime(9), mode: "idle_companion" });
  assert.equal(fresh.id, "time_of_day_morning");
  assert.equal(evaluateAmbient({ now: localTime(9), mode: "rest_interactive" }), null);
  assert.equal(evaluateAmbient(input({ mode: "rest_interactive", focusCount: 5 })), null);
});

test("idle_return fires only after a full 24 hours with a completed-focus timestamp", () => {
  const now = localTime(9);
  const timeSeen = "time_of_day_morning:2026-01-15";
  const oldFocus = new Date(now.getTime() - AMBIENT_IDLE_RETURN_MS);

  const atBoundary = evaluateAmbient(input({ now, lastFocusCompletedAt: oldFocus }));
  assert.deepEqual(atBoundary, {
    id: "idle_return",
    kind: "idle_return",
    priority: AMBIENT_PRIORITY.idle_return,
    dedupeKey: "idle_return:2026-01-15",
    reason: "24h_since_last_focus",
  });

  // Epoch milliseconds are accepted as well as Date objects.
  assert.deepEqual(
    evaluateAmbient(input({ now, lastFocusCompletedAt: oldFocus.getTime() })),
    atBoundary,
  );

  assert.equal(evaluateAmbient(input({
    now,
    lastFocusCompletedAt: new Date(now.getTime() - AMBIENT_IDLE_RETURN_MS + 1),
    seenReactionKeys: [timeSeen],
  })), null);
  assert.equal(evaluateAmbient(input({
    now,
    lastFocusCompletedAt: new Date(now.getTime() - 23 * HOUR_MS),
    seenReactionKeys: [timeSeen],
  })), null);
  assert.equal(evaluateAmbient(input({ now, seenReactionKeys: [timeSeen] })), null);
  assert.equal(evaluateAmbient(input({
    now,
    lastFocusCompletedAt: new Date(now.getTime() + HOUR_MS),
    seenReactionKeys: [timeSeen],
  })), null);
  assert.equal(evaluateAmbient(input({
    now,
    lastFocusCompletedAt: new Date(Number.NaN),
    seenReactionKeys: [timeSeen],
  })), null);
});

test("idle_return is offered at most once per local day and returns again the next day", () => {
  const now = localTime(9);
  const oldFocus = new Date(now.getTime() - 25 * HOUR_MS);

  const first = evaluateAmbient(input({ now, lastFocusCompletedAt: oldFocus }));
  assert.equal(first.id, "idle_return");
  assert.equal(first.dedupeKey, "idle_return:2026-01-15");

  // The consumed idle key falls through to the lower-priority time reaction.
  const laterSameDay = evaluateAmbient(input({
    now: localTime(15),
    lastFocusCompletedAt: oldFocus,
    seenReactionKeys: [first.dedupeKey],
  }));
  assert.equal(laterSameDay.id, "time_of_day_noon");

  const sameDayIsolated = evaluateAmbient(input({
    now: localTime(15),
    lastFocusCompletedAt: oldFocus,
    seenReactionKeys: [first.dedupeKey, "time_of_day_noon:2026-01-15"],
  }));
  assert.equal(sameDayIsolated, null);

  const nextDay = evaluateAmbient(input({
    now: localTime(9, 0, 0, 0, 16),
    lastFocusCompletedAt: oldFocus,
    seenReactionKeys: [first.dedupeKey],
  }));
  assert.equal(nextDay.id, "idle_return");
  assert.equal(nextDay.dedupeKey, "idle_return:2026-01-16");
});

test("silent_focus, hidden and suppressed block every reaction, even an unclaimed milestone", () => {
  const now = localTime(9);
  const oldFocus = new Date(now.getTime() - 25 * HOUR_MS);
  const due = { now, focusCount: 10, lastFocusCompletedAt: oldFocus };

  for (const mode of ["silent_focus", "hidden"]) {
    assert.equal(evaluateAmbient({ ...due, mode }), null);
  }
  assert.equal(evaluateAmbient({ ...due, mode: "idle_companion", suppressed: true }), null);
  assert.equal(evaluateAmbient({ ...due, mode: "rest_interactive", suppressed: true }), null);
});

test("time-of-day and idle_return only appear in idle_companion; milestones also in rest_interactive", () => {
  const now = localTime(9);
  const oldFocus = new Date(now.getTime() - 25 * HOUR_MS);

  assert.equal(evaluateAmbient(input({ mode: "rest_interactive", now })), null);
  assert.equal(evaluateAmbient(input({ mode: "rest_interactive", now, lastFocusCompletedAt: oldFocus })), null);
  assert.equal(evaluateAmbient(input({ mode: "rest_interactive", now, focusCount: 10 }))?.kind, "milestone");
  assert.equal(evaluateAmbient(input({ mode: "idle_companion", now, focusCount: 10 }))?.kind, "milestone");
});

test("the 30 minute cooldown blocks time-of-day and idle at one millisecond short, allows the exact boundary", () => {
  const now = localTime(9);
  const timeSeen = "time_of_day_morning:2026-01-15";

  assert.equal(evaluateAmbient(input({
    now,
    lastReactionAt: new Date(now.getTime() - AMBIENT_COOLDOWN_MS + 1),
  })), null);

  const atBoundary = evaluateAmbient(input({
    now,
    lastReactionAt: new Date(now.getTime() - AMBIENT_COOLDOWN_MS),
  }));
  assert.equal(atBoundary.id, "time_of_day_morning");
  assert.deepEqual(
    evaluateAmbient(input({ now, lastReactionAt: now.getTime() - AMBIENT_COOLDOWN_MS })),
    atBoundary,
  );

  assert.equal(evaluateAmbient(input({ now, lastReactionAt: now.getTime() + 1 })), null);

  const oldFocus = new Date(now.getTime() - AMBIENT_IDLE_RETURN_MS);
  assert.equal(evaluateAmbient(input({
    now,
    lastFocusCompletedAt: oldFocus,
    lastReactionAt: now.getTime() - AMBIENT_COOLDOWN_MS + 1,
  })), null);
  assert.equal(evaluateAmbient(input({
    now,
    lastFocusCompletedAt: oldFocus,
    lastReactionAt: now.getTime() - AMBIENT_COOLDOWN_MS,
  }))?.id, "idle_return");

  // A seen time key isolates the idle candidate in the blocked case.
  assert.equal(evaluateAmbient(input({
    now,
    lastFocusCompletedAt: oldFocus,
    lastReactionAt: now.getTime(),
    seenReactionKeys: [timeSeen],
  })), null);
});

test("milestones ignore cooldown and outrank idle_return and time-of-day reactions", () => {
  const now = localTime(9);
  const oldFocus = new Date(now.getTime() - AMBIENT_IDLE_RETURN_MS);

  const reaction = evaluateAmbient(input({
    now,
    focusCount: 10,
    lastFocusCompletedAt: oldFocus,
    lastReactionAt: now.getTime(),
  }));
  assert.equal(reaction.id, "milestone_focus_10");
  assert.equal(reaction.kind, "milestone");
  assert.equal(reaction.priority, AMBIENT_MILESTONES.find((milestone) => milestone.id === "milestone_focus_10").priority);
  assert.ok(reaction.priority > AMBIENT_PRIORITY.idle_return);
  assert.ok(reaction.priority > AMBIENT_PRIORITY.time_of_day);

  // Once the milestone is claimed, the cooldown correctly blocks the lower candidates.
  assert.equal(evaluateAmbient(input({
    now,
    focusCount: 10,
    lastFocusCompletedAt: oldFocus,
    lastReactionAt: now.getTime(),
    seenReactionKeys: ["milestone_focus_10"],
  })), null);
});

test("when several milestones qualify, the highest priority one is returned", () => {
  const reaction = evaluateAmbient(input({
    mode: "rest_interactive",
    focusCount: 50,
    breakCount: 100,
  }));
  assert.equal(reaction.id, "milestone_break_100");
  assert.equal(reaction.priority, Math.max(
    AMBIENT_MILESTONES.find((milestone) => milestone.id === "milestone_focus_50").priority,
    AMBIENT_MILESTONES.find((milestone) => milestone.id === "milestone_break_100").priority,
  ));

  // Same threshold: the documented table order makes focus win over break.
  assert.equal(evaluateAmbient(input({
    mode: "rest_interactive",
    focusCount: 10,
    breakCount: 10,
  })).id, "milestone_focus_10");
});

test("invalid, unknown and negative inputs fail closed without throwing", () => {
  const invalid = [
    undefined,
    null,
    0,
    "ambient",
    [],
    {},
    input({ now: new Date(Number.NaN) }),
    input({ now: "2026-01-15" }),
    input({ now: undefined }),
    input({ mode: "focus" }),
    input({ suppressed: "true" }),
    input({ suppressed: 1 }),
    input({ focusCount: -1 }),
    input({ focusCount: 1.5 }),
    input({ focusCount: Number.NaN }),
    input({ focusCount: Number.POSITIVE_INFINITY }),
    input({ focusCount: "10" }),
    input({ breakCount: -1 }),
    input({ lastFocusCompletedAt: new Date(Number.NaN) }),
    input({ lastFocusCompletedAt: "yesterday" }),
    input({ lastReactionAt: Number.NaN }),
    input({ lastReactionAt: Number.NEGATIVE_INFINITY }),
    input({ seenReactionKeys: "time_of_day_morning:2026-01-15" }),
    input({ seenReactionKeys: [42] }),
    input({ extra: true }),
  ];

  for (const [index, value] of invalid.entries()) {
    let reaction = "not called";
    assert.doesNotThrow(() => {
      reaction = evaluateAmbient(value);
    }, `invalid input ${index}`);
    assert.equal(reaction, null, `invalid input ${index}`);
  }

  assert.equal(classifyAmbientTime(new Date(Number.NaN)), null);
  assert.equal(classifyAmbientTime(null), null);
  assert.equal(classifyAmbientTime("2026-01-15"), null);
});

test("evaluation is deterministic and never mutates a frozen input", () => {
  const now = localTime(9);
  const source = input({
    now,
    focusCount: 10,
    lastFocusCompletedAt: new Date(now.getTime() - AMBIENT_IDLE_RETURN_MS),
  });
  const snapshot = structuredClone(source);
  deepFreeze(source);

  const first = evaluateAmbient(source);
  const second = evaluateAmbient(source);
  assert.deepEqual(first, second);
  assert.notStrictEqual(first, second);
  assert.deepEqual(source, snapshot);

  first.id = "milestone_break_1";
  assert.equal(evaluateAmbient(source).id, "milestone_focus_10");

  const minimal = evaluateAmbient({ now: localTime(9), mode: "idle_companion" });
  const sameMinimal = evaluateAmbient(input({ now: localTime(9) }));
  assert.deepEqual(minimal, sameMinimal);
});

test("ambient.ts stays dependency-free and uses no clock, entropy, network or storage", () => {
  const source = readFileSync(new URL("../src/ambient.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m);

  for (const token of [
    "Date.now",
    "new Date(",
    "setTimeout",
    "setInterval",
    "requestAnimationFrame",
    "performance.now",
    "Math.random",
    "fetch(",
    "XMLHttpRequest",
    "localStorage",
    "sessionStorage",
    "window.",
    "document.",
    "navigator.",
  ]) {
    assert.equal(source.includes(token), false, token);
  }

  assert.equal(/\bstreak\b/i.test(source), false);

  const reactionIds = [
    "idle_return",
    ...AMBIENT_MILESTONES.map((milestone) => milestone.id),
    ...Object.keys(AMBIENT_TIME_OF_DAY_BOUNDARIES).map((period) => `time_of_day_${period}`),
  ];
  for (const id of reactionIds) {
    assert.doesNotMatch(id, /fail|debt|miss|punish|streak/i);
  }
});
