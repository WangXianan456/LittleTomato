import test from "node:test";
import assert from "node:assert/strict";
import { assessCompanion, companionEffects } from "../src/companionWiring.ts";

const IDLE = { status: "ready", phase: "focus" };
const FOCUS = { status: "running", phase: "focus" };
const SHORT_BREAK = { status: "running", phase: "short_break" };
const LONG_BREAK = { status: "running", phase: "long_break" };

const CLOSED = { speech: false, reminder: false, reaction: false, ambient: false };

const QUIET = { enabled: true, startMinute: 22 * 60, endMinute: 7 * 60 };

function sources(overrides = {}) {
  return {
    timer: IDLE,
    quietHours: { enabled: false, startMinute: 22 * 60, endMinute: 7 * 60 },
    minuteOfDay: 12 * 60,
    presence: { sleeping: false, hidden: false, fullscreen: false },
    reminderPending: false,
    nowMs: new Date(2026, 0, 15, 12, 0, 0, 0).getTime(),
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

function assertClosed(effects) {
  assert.equal(effects.speech, false);
  assert.equal(effects.reminder, false);
  assert.equal(effects.reaction, false);
  assert.equal(effects.ambient, false);
}

test("the three-state matrix maps timer phases to the documented switches", () => {
  const matrix = [
    [IDLE, "idle_companion"],
    [{ status: "ready", phase: "short_break" }, "idle_companion"],
    [{ status: "ready", phase: "long_break" }, "idle_companion"],
    [{ status: "paused", phase: "focus" }, "idle_companion"],
    [{ status: "paused", phase: "short_break" }, "idle_companion"],
    [{ status: "completed", phase: "focus" }, "idle_companion"],
    [{ status: "completed", phase: "long_break" }, "idle_companion"],
  ];
  for (const [timer, reason] of matrix) {
    assert.deepEqual(companionEffects(sources({ timer })), {
      speech: true,
      reminder: false,
      reaction: true,
      ambient: true,
      reason,
    });
  }

  assert.deepEqual(companionEffects(sources({ timer: FOCUS })), {
    speech: false,
    reminder: false,
    reaction: false,
    ambient: false,
    reason: "silent_focus",
  });

  for (const timer of [SHORT_BREAK, LONG_BREAK]) {
    assert.deepEqual(companionEffects(sources({ timer })), {
      speech: true,
      reminder: false,
      reaction: true,
      ambient: true,
      reason: "rest_break",
    });
  }
});

test("hard gates close every switch and win over an active reminder", () => {
  const gates = [
    ["fullscreen", { presence: { sleeping: false, hidden: false, fullscreen: true } }],
    ["auto_hidden", { presence: { sleeping: false, hidden: true, fullscreen: false } }],
  ];
  for (const [reason, override] of gates) {
    const effects = companionEffects(sources({ timer: FOCUS, reminderPending: true, ...override }));
    assert.deepEqual(effects, { ...CLOSED, reason });
  }

  // Gate priority: fullscreen outranks hidden when both are reported.
  assert.equal(
    companionEffects(sources({ timer: FOCUS, presence: { sleeping: false, hidden: true, fullscreen: true } })).reason,
    "fullscreen",
  );
});

test("quiet hours use local half-open windows, including past midnight", () => {
  const quietSources = minute => sources({ quietHours: QUIET, minuteOfDay: minute });

  for (const minute of [22 * 60, 23 * 60 + 30, 0, 4 * 60 + 59, 5 * 60, 6 * 60 + 59]) {
    const effects = companionEffects(quietSources(minute));
    assert.deepEqual(effects, { ...CLOSED, reason: "quiet_hours" }, `minute ${minute} should be quiet`);
  }
  for (const minute of [7 * 60, 12 * 60, 18 * 60, 21 * 60 + 59]) {
    assert.deepEqual(companionEffects(quietSources(minute)), {
      speech: true,
      reminder: false,
      reaction: true,
      ambient: true,
      reason: "idle_companion",
    }, `minute ${minute} should not be quiet`);
  }

  // A disabled schedule never suppresses anything, even at 23:30.
  assert.equal(companionEffects(sources({ minuteOfDay: 23 * 60 + 30 })).reason, "idle_companion");
  // Equal start/end is treated as "not configured" by companion.ts.
  assert.equal(
    companionEffects(sources({ minuteOfDay: 22 * 60, quietHours: { enabled: true, startMinute: 22 * 60, endMinute: 22 * 60 } })).reason,
    "idle_companion",
  );
  // A pending reminder is still deferred during quiet hours.
  assert.deepEqual(companionEffects(sources({ timer: FOCUS, reminderPending: true, quietHours: QUIET, minuteOfDay: 23 * 60 })), {
    ...CLOSED,
    reason: "quiet_hours",
  });
});

test("a pending reminder is delivered even in silent focus while speech and reactions stay off", () => {
  assert.deepEqual(companionEffects(sources({ timer: FOCUS, reminderPending: true })), {
    speech: false,
    reminder: true,
    reaction: false,
    ambient: false,
    reason: "pending_reminder",
  });
  assert.deepEqual(companionEffects(sources({ timer: SHORT_BREAK, reminderPending: true })), {
    speech: true,
    reminder: true,
    reaction: true,
    ambient: false,
    reason: "pending_reminder",
  });
  assert.deepEqual(companionEffects(sources({ timer: IDLE, reminderPending: true })), {
    speech: true,
    reminder: true,
    reaction: true,
    ambient: false,
    reason: "pending_reminder",
  });
});

test("sleeping suppresses autonomous activity but a reminder can wake the pet", () => {
  for (const timer of [IDLE, FOCUS, SHORT_BREAK]) {
    assert.deepEqual(companionEffects(sources({ timer, presence: { sleeping: true, hidden: false, fullscreen: false } })), {
      ...CLOSED,
      reason: "sleeping",
    });
  }

  // Hidden and quiet hours outrank sleeping.
  assert.equal(
    companionEffects(sources({ presence: { sleeping: true, hidden: true, fullscreen: false } })).reason,
    "auto_hidden",
  );
  assert.equal(
    companionEffects(sources({ presence: { sleeping: true, hidden: false, fullscreen: false }, quietHours: QUIET, minuteOfDay: 23 * 60 })).reason,
    "quiet_hours",
  );

  // With a deliverable reminder the pet is treated as woken (mode unchanged, no ambient bubble).
  assert.deepEqual(companionEffects(sources({ timer: IDLE, presence: { sleeping: true, hidden: false, fullscreen: false }, reminderPending: true })), {
    speech: true,
    reminder: true,
    reaction: true,
    ambient: false,
    reason: "pending_reminder",
  });
});

test("an unknown minuteOfDay is derived from the injected nowMs, never from a system clock", () => {
  // Late night without an explicit minute: quiet hours still apply via nowMs.
  const lateNight = sources({
    minuteOfDay: null,
    nowMs: new Date(2026, 0, 15, 23, 30, 0, 0).getTime(),
    quietHours: QUIET,
  });
  assert.deepEqual(companionEffects(lateNight), { ...CLOSED, reason: "quiet_hours" });

  // Daytime via nowMs is not quiet.
  const daytime = sources({
    minuteOfDay: null,
    nowMs: new Date(2026, 0, 15, 9, 15, 0, 0).getTime(),
    quietHours: QUIET,
  });
  assert.equal(companionEffects(daytime).reason, "idle_companion");

  // No minute and no usable timestamp while quiet hours cross midnight: fail closed.
  const unknownTime = sources({ minuteOfDay: null, nowMs: Number.NaN, quietHours: QUIET });
  assert.deepEqual(companionEffects(unknownTime), { ...CLOSED, reason: "invalid_quiet_hours" });

  // Without quiet hours the current minute is irrelevant, so it is not needed.
  const noQuiet = sources({ minuteOfDay: null, nowMs: Number.NaN });
  assert.deepEqual(companionEffects(noQuiet), {
    speech: true,
    reminder: false,
    reaction: true,
    ambient: true,
    reason: "idle_companion",
  });

  // An explicit minuteOfDay wins; a broken nowMs is then ignored.
  assert.equal(
    companionEffects(sources({ minuteOfDay: 23 * 60 + 30, nowMs: Number.NaN, quietHours: QUIET })).reason,
    "quiet_hours",
  );
});

test("malformed sources fail closed without throwing", () => {
  const invalid = [
    undefined,
    null,
    42,
    "sources",
    [],
    sources({ timer: null }),
    sources({ timer: undefined }),
    sources({ timer: { status: "running" } }),
    sources({ timer: { status: "nope", phase: "focus" } }),
    sources({ presence: 42 }),
    sources({ presence: { sleeping: "yes", hidden: false, fullscreen: false } }),
    sources({ presence: { sleeping: false, hidden: 1, fullscreen: false } }),
    sources({ quietHours: 42 }),
    sources({ quietHours: { enabled: "true", startMinute: 22 * 60, endMinute: 7 * 60 } }),
    sources({ reminderPending: "pending" }),
    sources({ minuteOfDay: Number.NaN }),
    sources({ minuteOfDay: -1 }),
    sources({ minuteOfDay: 1440 }),
    sources({ minuteOfDay: 12.5 }),
    sources({ minuteOfDay: "720" }),
  ];

  for (const value of invalid) {
    const effects = assertDoesNotThrowEffects(value);
    assert.deepEqual(effects, { ...CLOSED, reason: "invalid_input" });
  }
});

function assertDoesNotThrowEffects(value) {
  let effects;
  assert.doesNotThrow(() => { effects = companionEffects(value); });
  return effects;
}

test("invalid quiet-hour boundaries degrade to invalid_quiet_hours", () => {
  const invalidWindows = [
    { enabled: true, startMinute: Number.NaN, endMinute: 7 * 60 },
    { enabled: true, startMinute: 22 * 60, endMinute: Number.NaN },
    { enabled: true, startMinute: 22 * 60, endMinute: "420" },
    { enabled: true, startMinute: 1500, endMinute: 7 * 60 },
    { enabled: true, startMinute: null, endMinute: 7 * 60 },
    { enabled: true, startMinute: 22 * 60, endMinute: undefined },
  ];
  for (const quietHours of invalidWindows) {
    const effects = assertDoesNotThrowEffects(sources({ quietHours, minuteOfDay: 23 * 60 }));
    assert.deepEqual(effects, { ...CLOSED, reason: "invalid_quiet_hours" }, `window: ${JSON.stringify(quietHours)}`);
  }

  // Unused bounds are ignored when the schedule is disabled.
  const disabled = sources({ quietHours: { enabled: false, startMinute: Number.NaN, endMinute: "junk" } });
  assert.equal(companionEffects(disabled).reason, "idle_companion");

  // Unknown minute with a cross-midnight window cannot be evaluated: fail closed.
  const unknown = sources({
    quietHours: { enabled: true, startMinute: 22 * 60, endMinute: 7 * 60 },
    minuteOfDay: null,
    nowMs: Number.NaN,
  });
  assert.equal(companionEffects(unknown).reason, "invalid_quiet_hours");

  // Equal bounds do not need the current minute at all.
  const equal = sources({
    quietHours: { enabled: true, startMinute: 22 * 60, endMinute: 22 * 60 },
    minuteOfDay: null,
    nowMs: Number.NaN,
  });
  assert.equal(companionEffects(equal).reason, "idle_companion");
});

test("missing presence or quietHours objects keep the companion defaults", () => {
  assert.deepEqual(companionEffects(sources({ presence: null })), companionEffects(sources()));
  assert.deepEqual(companionEffects(sources({ presence: undefined })), companionEffects(sources()));
  assert.deepEqual(companionEffects(sources({ quietHours: null })), companionEffects(sources()));
  assert.deepEqual(companionEffects(sources({ quietHours: undefined })), companionEffects(sources()));
  // Presence fields may be omitted individually; they default to false like companion.ts.
  assert.deepEqual(companionEffects(sources({ presence: {} })), companionEffects(sources()));
});

test("extra unrelated fields are ignored instead of failing the adapter", () => {
  const effects = companionEffects({ ...sources(), focusedCharacter: "tomato", debugFlag: true });
  assert.deepEqual(effects, companionEffects(sources()));
});

test("the adapter is pure: frozen input works and repeated calls agree", () => {
  const input = deepFreeze(sources({ timer: FOCUS }));
  const first = companionEffects(input);
  const second = companionEffects(input);
  assert.deepEqual(first, second);
  assert.notEqual(first, second);
  assert.deepEqual(input, sources({ timer: FOCUS }));

  const frozenIdle = deepFreeze(sources());
  assert.deepEqual(companionEffects(frozenIdle), {
    speech: true,
    reminder: false,
    reaction: true,
    ambient: true,
    reason: "idle_companion",
  });
});

test("assessCompanion exposes the mode needed by the ambient wiring", () => {
  const matrix = [
    [IDLE, "idle_companion"],
    [FOCUS, "silent_focus"],
    [SHORT_BREAK, "rest_interactive"],
    [LONG_BREAK, "rest_interactive"],
  ];
  for (const [timer, mode] of matrix) {
    const assessment = assessCompanion(sources({ timer }));
    assert.equal(assessment.mode, mode);
    assert.deepEqual(assessment.effects, companionEffects(sources({ timer })));
  }

  const gated = assessCompanion(sources({ timer: FOCUS, presence: { sleeping: false, hidden: false, fullscreen: true } }));
  assert.equal(gated.mode, "silent_focus");
  assert.deepEqual(gated.effects, { ...CLOSED, reason: "fullscreen" });

  const closed = assessCompanion(null);
  assert.equal(closed.mode, "idle_companion");
  assert.deepEqual(closed.effects, { ...CLOSED, reason: "invalid_input" });
});
