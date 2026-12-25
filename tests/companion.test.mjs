import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decideCompanion } from "../src/companion.ts";

const FOCUS = { status: "running", phase: "focus" };
const SHORT_BREAK = { status: "running", phase: "short_break" };
const LONG_BREAK = { status: "running", phase: "long_break" };
const IDLE = { status: "ready", phase: "focus" };

function presence(overrides = {}) {
  return { fullscreen: false, screenLocked: false, autoHidden: false, sleeping: false, ...overrides };
}

function input(overrides = {}) {
  return {
    timer: IDLE,
    presence: presence(),
    userHidden: false,
    restRitualActive: false,
    reducedMotion: false,
    quietHours: false,
    quietStartMinutes: 22 * 60,
    quietEndMinutes: 7 * 60,
    nowMinutes: 12 * 60,
    reminderPending: false,
    reminderSoundEnabled: false,
    ...overrides,
  };
}

function assertNoPermissions(decision) {
  assert.equal(decision.allowBubble, false);
  assert.equal(decision.allowProactiveSpeech, false);
  assert.equal(decision.allowSound, false);
  assert.equal(decision.allowMotion, false);
  assert.equal(decision.allowInteraction, false);
  assert.equal(decision.reminderDelivery, "defer");
}

function assertFailClosed(decision, reason) {
  assert.equal(decision.mode, "idle_companion");
  assert.equal(decision.reason, reason);
  assertNoPermissions(decision);
}

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test("a running focus phase is silent_focus: no autonomous permission, interaction stays allowed", () => {
  const decision = decideCompanion(input({ timer: FOCUS }));
  assert.deepEqual(decision, {
    mode: "silent_focus",
    allowBubble: false,
    allowProactiveSpeech: false,
    allowSound: false,
    allowMotion: false,
    allowInteraction: true,
    reminderDelivery: "defer",
    reason: "silent_focus",
  });
});

test("running short and long breaks and an active rest ritual are rest_interactive", () => {
  for (const timer of [SHORT_BREAK, LONG_BREAK]) {
    const decision = decideCompanion(input({ timer }));
    assert.equal(decision.mode, "rest_interactive");
    assert.equal(decision.reason, "rest_break");
    assert.equal(decision.allowBubble, true);
    assert.equal(decision.allowProactiveSpeech, true);
    assert.equal(decision.allowSound, false);
    assert.equal(decision.allowMotion, true);
    assert.equal(decision.allowInteraction, true);
    assert.equal(decision.reminderDelivery, "defer");
  }

  for (const timer of [IDLE, { status: "paused", phase: "short_break" }, { status: "completed", phase: "focus" }]) {
    const decision = decideCompanion(input({ timer, restRitualActive: true }));
    assert.equal(decision.mode, "rest_interactive");
    assert.equal(decision.reason, "rest_ritual");
    assert.equal(decision.allowBubble, true);
    assert.equal(decision.allowProactiveSpeech, true);
    assert.equal(decision.allowInteraction, true);
  }
});

test("ready, paused and completed timers without a ritual are idle_companion", () => {
  for (const timer of [
    IDLE,
    { status: "paused", phase: "focus" },
    { status: "paused", phase: "short_break" },
    { status: "completed", phase: "long_break" },
  ]) {
    const decision = decideCompanion(input({ timer }));
    assert.equal(decision.mode, "idle_companion");
    assert.equal(decision.reason, "idle_companion");
    assert.equal(decision.allowBubble, true);
    assert.equal(decision.allowProactiveSpeech, true);
    assert.equal(decision.allowSound, false);
    assert.equal(decision.allowMotion, true);
    assert.equal(decision.allowInteraction, true);
    assert.equal(decision.reminderDelivery, "defer");
  }
});

test("a stale rest ritual cannot unlock silent focus", () => {
  const decision = decideCompanion(input({ timer: FOCUS, restRitualActive: true }));
  assert.equal(decision.mode, "silent_focus");
  assert.equal(decision.reason, "silent_focus");
  assert.equal(decision.allowBubble, false);
  assert.equal(decision.allowMotion, false);
  assert.equal(decision.allowInteraction, true);
});

test("each hard gate removes every permission and defers even an enabled pending reminder", () => {
  const cases = [
    ["fullscreen", { presence: presence({ fullscreen: true }) }],
    ["screen_locked", { presence: presence({ screenLocked: true }) }],
    ["auto_hidden", { presence: presence({ autoHidden: true }) }],
    ["user_hidden", { userHidden: true }],
    ["quiet_hours", { quietHours: true, nowMinutes: 23 * 60 }],
  ];

  for (const [reason, override] of cases) {
    const decision = decideCompanion(input({
      timer: FOCUS,
      reminderPending: true,
      reminderSoundEnabled: true,
      ...override,
    }));
    assert.equal(decision.reason, reason);
    assert.equal(decision.mode, "silent_focus");
    assertNoPermissions(decision);
  }
});

test("hard gates have a fixed priority and outrank sleeping", () => {
  const all = input({
    timer: FOCUS,
    presence: presence({ fullscreen: true, screenLocked: true, autoHidden: true, sleeping: true }),
    userHidden: true,
    quietHours: true,
    nowMinutes: 23 * 60,
  });
  const cascade = [
    ["fullscreen", all],
    ["screen_locked", { ...all, presence: { ...all.presence, fullscreen: false } }],
    ["auto_hidden", { ...all, presence: { ...all.presence, fullscreen: false, screenLocked: false } }],
    ["user_hidden", { ...all, presence: { ...all.presence, fullscreen: false, screenLocked: false, autoHidden: false } }],
    ["quiet_hours", { ...all, presence: { ...all.presence, fullscreen: false, screenLocked: false, autoHidden: false }, userHidden: false }],
  ];
  for (const [reason, value] of cascade) {
    const decision = decideCompanion(value);
    assert.equal(decision.reason, reason);
    assertNoPermissions(decision);
  }

  const sleepingOnly = {
    ...all,
    presence: presence({ sleeping: true }),
    userHidden: false,
    quietHours: false,
  };
  assert.equal(decideCompanion(sleepingOnly).reason, "sleeping");
  assert.equal(decideCompanion({ ...sleepingOnly, reminderPending: true }).reason, "pending_reminder");
});

test("a pending reminder does not change the mode but becomes deliverable", () => {
  for (const [timer, mode] of [
    [FOCUS, "silent_focus"],
    [SHORT_BREAK, "rest_interactive"],
    [IDLE, "idle_companion"],
  ]) {
    const withoutReminder = decideCompanion(input({ timer }));
    const withReminder = decideCompanion(input({ timer, reminderPending: true }));
    assert.equal(withoutReminder.mode, mode);
    assert.equal(withReminder.mode, mode);
    assert.equal(withoutReminder.reminderDelivery, "defer");
    assert.equal(withReminder.reminderDelivery, "deliver");
    assert.equal(withReminder.reason, "pending_reminder");
    assert.equal(withReminder.allowBubble, withoutReminder.allowBubble);
    assert.equal(withReminder.allowProactiveSpeech, withoutReminder.allowProactiveSpeech);
    assert.equal(withReminder.allowMotion, withoutReminder.allowMotion);
    assert.equal(withReminder.allowInteraction, true);
    assert.equal(withReminder.allowSound, false);
  }
});

test("allowSound is granted only by a deliverable reminder with reminderSoundEnabled", () => {
  for (const timer of [FOCUS, SHORT_BREAK, IDLE]) {
    assert.equal(decideCompanion(input({ timer, reminderSoundEnabled: true })).allowSound, false);
    assert.equal(decideCompanion(input({ timer, reminderPending: true })).allowSound, false);
    assert.equal(decideCompanion(input({ timer, reminderPending: true, reminderSoundEnabled: true })).allowSound, true);
    assert.equal(
      decideCompanion(input({ timer, reducedMotion: true, reminderPending: true, reminderSoundEnabled: true })).allowSound,
      true,
    );
  }

  const blocked = decideCompanion(input({
    timer: IDLE,
    reminderPending: true,
    reminderSoundEnabled: true,
    quietHours: true,
    nowMinutes: 23 * 60,
  }));
  assert.equal(blocked.allowSound, false);

  const drowsy = decideCompanion(input({
    timer: IDLE,
    presence: presence({ sleeping: true }),
    reminderPending: true,
    reminderSoundEnabled: true,
  }));
  assert.equal(drowsy.reminderDelivery, "deliver");
  assert.equal(drowsy.allowSound, true);
});

test("sleeping suppresses autonomous activity but still allows manual interaction", () => {
  for (const [timer, mode] of [
    [FOCUS, "silent_focus"],
    [SHORT_BREAK, "rest_interactive"],
    [IDLE, "idle_companion"],
  ]) {
    const decision = decideCompanion(input({ timer, presence: presence({ sleeping: true }) }));
    assert.equal(decision.mode, mode);
    assert.equal(decision.reason, "sleeping");
    assert.equal(decision.allowBubble, false);
    assert.equal(decision.allowProactiveSpeech, false);
    assert.equal(decision.allowSound, false);
    assert.equal(decision.allowMotion, false);
    assert.equal(decision.allowInteraction, true);
    assert.equal(decision.reminderDelivery, "defer");
  }
});

test("a pending reminder wakes a sleeping companion without changing its mode", () => {
  for (const [timer, mode] of [
    [FOCUS, "silent_focus"],
    [SHORT_BREAK, "rest_interactive"],
    [IDLE, "idle_companion"],
  ]) {
    const sleeping = decideCompanion(input({
      timer,
      presence: presence({ sleeping: true }),
      reminderPending: true,
    }));
    const awake = decideCompanion(input({ timer, reminderPending: true }));
    assert.deepEqual(sleeping, awake);
    assert.equal(sleeping.mode, mode);
    assert.equal(sleeping.reminderDelivery, "deliver");
    assert.equal(sleeping.reason, "pending_reminder");
    assert.equal(sleeping.allowInteraction, true);
  }
});

test("reducedMotion disables autonomous motion in every mode without blocking interaction", () => {
  for (const [timer, mode, bubbles] of [
    [FOCUS, "silent_focus", false],
    [SHORT_BREAK, "rest_interactive", true],
    [IDLE, "idle_companion", true],
  ]) {
    const decision = decideCompanion(input({ timer, reducedMotion: true }));
    assert.equal(decision.mode, mode);
    assert.equal(decision.allowMotion, false);
    assert.equal(decision.allowBubble, bubbles);
    assert.equal(decision.allowProactiveSpeech, bubbles);
    assert.equal(decision.allowSound, false);
    assert.equal(decision.allowInteraction, true);
  }
  assert.equal(decideCompanion(input({ timer: IDLE })).allowMotion, true);
});

test("quiet hours cross midnight with a left-closed right-open window", () => {
  const at = (nowMinutes) => decideCompanion(input({
    timer: FOCUS,
    quietHours: true,
    quietStartMinutes: 22 * 60,
    quietEndMinutes: 7 * 60,
    nowMinutes,
  }));

  for (const nowMinutes of [22 * 60, 23 * 60 + 30, 0, 6 * 60 + 59]) {
    const decision = at(nowMinutes);
    assert.equal(decision.reason, "quiet_hours", String(nowMinutes));
    assert.equal(decision.mode, "silent_focus");
    assertNoPermissions(decision);
  }

  for (const nowMinutes of [21 * 60 + 59, 7 * 60, 12 * 60]) {
    const decision = at(nowMinutes);
    assert.notEqual(decision.reason, "quiet_hours", String(nowMinutes));
    assert.equal(decision.mode, "silent_focus");
    assert.equal(decision.allowInteraction, true);
  }
});

test("a same-day quiet window is also left-closed right-open", () => {
  const at = (nowMinutes) => decideCompanion(input({
    quietHours: true,
    quietStartMinutes: 9 * 60,
    quietEndMinutes: 17 * 60,
    nowMinutes,
  }));
  assert.equal(at(8 * 60 + 59).reason, "idle_companion");
  assert.equal(at(9 * 60).reason, "quiet_hours");
  assert.equal(at(16 * 60 + 59).reason, "quiet_hours");
  assert.equal(at(17 * 60).reason, "idle_companion");
});

test("quietHours=false and equal start/end both mean quiet hours are not active", () => {
  const off = decideCompanion(input({
    quietHours: false,
    quietStartMinutes: 22 * 60,
    quietEndMinutes: 7 * 60,
    nowMinutes: 23 * 60,
  }));
  assert.equal(off.reason, "idle_companion");
  assert.equal(off.allowBubble, true);

  for (const nowMinutes of [0, 10 * 60, 1439]) {
    const equal = decideCompanion(input({
      quietHours: true,
      quietStartMinutes: 10 * 60,
      quietEndMinutes: 10 * 60,
      nowMinutes,
    }));
    assert.equal(equal.reason, "idle_companion");
    assert.equal(equal.allowBubble, true);
    assert.equal(equal.reminderDelivery, "defer");
  }
});

test("invalid or missing quiet-hour values fail closed without throwing", () => {
  const invalid = [
    input({ quietHours: true, nowMinutes: Number.NaN }),
    input({ quietHours: true, nowMinutes: Number.POSITIVE_INFINITY }),
    input({ quietHours: true, nowMinutes: Number.NEGATIVE_INFINITY }),
    input({ quietHours: true, nowMinutes: -1 }),
    input({ quietHours: true, nowMinutes: 1440 }),
    input({ quietHours: true, nowMinutes: 12.5 }),
    input({ quietHours: true, nowMinutes: "720" }),
    input({ quietHours: true, nowMinutes: undefined }),
    input({ quietHours: true, quietStartMinutes: Number.NaN }),
    input({ quietHours: true, quietStartMinutes: -1 }),
    input({ quietHours: true, quietStartMinutes: 1440 }),
    input({ quietHours: true, quietStartMinutes: 22.5 }),
    input({ quietHours: true, quietStartMinutes: undefined }),
    input({ quietHours: true, quietEndMinutes: Number.POSITIVE_INFINITY }),
    input({ quietHours: true, quietEndMinutes: 1440 }),
    input({ quietHours: true, quietEndMinutes: "07:00" }),
    input({ quietHours: true, quietEndMinutes: undefined }),
    input({ quietHours: false, nowMinutes: Number.NaN }),
    input({ quietHours: false, quietStartMinutes: Number.POSITIVE_INFINITY }),
  ];

  for (const value of invalid) {
    let decision;
    assert.doesNotThrow(() => { decision = decideCompanion(value); });
    assertFailClosed(decision, "invalid_quiet_hours");
  }

  const focused = decideCompanion(input({ timer: FOCUS, quietHours: true, nowMinutes: Number.NaN }));
  assert.equal(focused.mode, "silent_focus");
  assert.equal(focused.reason, "invalid_quiet_hours");
  assertNoPermissions(focused);
});

test("unknown, missing and mistyped input fails closed without throwing", () => {
  const invalid = [
    undefined,
    null,
    0,
    "focus",
    [],
    () => {},
    {},
    { timer: null },
    { timer: { status: "running" } },
    { timer: { status: "running", phase: "break" } },
    { timer: { status: "active", phase: "focus" } },
    { timer: { status: "running", phase: "focus", extra: true } },
    input({ timer: "running" }),
    input({ presence: presence({ fullscreen: "yes" }) }),
    input({ presence: presence({ screenLocked: 1 }) }),
    input({ presence: presence({ autoHidden: null }) }),
    input({ presence: presence({ sleeping: "true" }) }),
    input({ presence: { fullscreen: false, unknown: true } }),
    input({ presence: [] }),
    input({ presence: "awake" }),
    input({ userHidden: 1 }),
    input({ restRitualActive: "yes" }),
    input({ reducedMotion: 0 }),
    input({ quietHours: 1 }),
    input({ reminderPending: "true" }),
    input({ reminderSoundEnabled: 1 }),
    input({ unexpected: true }),
    [input()],
  ];

  for (const value of invalid) {
    let decision;
    assert.doesNotThrow(() => { decision = decideCompanion(value); });
    assertFailClosed(decision, "invalid_input");
  }
});

test("omitted optional fields use the documented conservative defaults", () => {
  assert.deepEqual(decideCompanion({ timer: IDLE }), decideCompanion(input()));
  assert.deepEqual(decideCompanion({ timer: IDLE, presence: null }), decideCompanion(input()));
  assert.deepEqual(decideCompanion({ timer: IDLE, presence: {} }), decideCompanion(input()));
  assert.deepEqual(decideCompanion({ timer: FOCUS }), decideCompanion(input({ timer: FOCUS })));
  assert.deepEqual(decideCompanion({ timer: SHORT_BREAK }), decideCompanion(input({ timer: SHORT_BREAK })));

  const defaults = decideCompanion({ timer: IDLE });
  assert.equal(defaults.mode, "idle_companion");
  assert.equal(defaults.allowBubble, true);
  assert.equal(defaults.allowProactiveSpeech, true);
  assert.equal(defaults.allowSound, false);
  assert.equal(defaults.allowMotion, true);
  assert.equal(defaults.allowInteraction, true);
  assert.equal(defaults.reminderDelivery, "defer");

  const explicitUndefined = decideCompanion({
    timer: IDLE,
    presence: undefined,
    userHidden: undefined,
    restRitualActive: undefined,
    reducedMotion: undefined,
    quietHours: undefined,
    quietStartMinutes: undefined,
    quietEndMinutes: undefined,
    nowMinutes: undefined,
    reminderPending: undefined,
    reminderSoundEnabled: undefined,
  });
  assert.deepEqual(explicitUndefined, defaults);
});

test("decisions are deterministic and never mutate or freeze the caller's input", () => {
  const values = [
    input(),
    input({ timer: FOCUS, reminderPending: true, reminderSoundEnabled: true }),
    input({ presence: presence({ sleeping: true }) }),
    input({ quietHours: true, nowMinutes: 23 * 60 }),
  ];

  for (const original of values) {
    const snapshot = structuredClone(original);
    deepFreeze(original);
    const first = decideCompanion(original);
    const second = decideCompanion(original);
    assert.deepEqual(first, second);
    assert.deepEqual(original, snapshot);
    assert.notStrictEqual(first, second);

    first.allowBubble = !first.allowBubble;
    assert.deepEqual(decideCompanion(original), second);
  }
});

test("companion.ts stays dependency-free and uses no clock, timer, DOM or entropy source", () => {
  const source = readFileSync(new URL("../src/companion.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m);
  for (const token of [
    "Date.now",
    "new Date(",
    "setTimeout",
    "setInterval",
    "requestAnimationFrame",
    "performance.now",
    "Math.random",
    "localStorage",
    "sessionStorage",
    "window.",
    "document.",
  ]) {
    assert.equal(source.includes(token), false, token);
  }
});
