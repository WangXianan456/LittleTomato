import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  chooseOnboardingPrompt,
  eligibleOnboardingAsks,
  initialOnboardingState,
  normalizeOnboardingState,
  onboardingAskPriority,
  onboardingSteps,
  onboardingThresholds,
  reduceOnboarding,
} from "../src/onboarding.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

function launched() {
  return reduceOnboarding(initialOnboardingState, { type: "launch" });
}

function completed() {
  let state = launched();
  for (let index = 0; index < onboardingSteps.length; index += 1) {
    state = reduceOnboarding(state, { type: "advance" });
  }
  return state;
}

function skipped() {
  return reduceOnboarding(launched(), { type: "skip_all" });
}

/** Build a walkthrough-finished state with the counters a test needs. */
function terminal(overrides = {}) {
  return normalizeOnboardingState({
    ...initialOnboardingState,
    stage: "completed",
    stepIndex: onboardingSteps.length,
    ...overrides,
  });
}

function respond(state, ask, response) {
  return reduceOnboarding(state, { type: "ask_response", ask, response });
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

test("the public vocabulary is stable, versioned and capped at three steps", () => {
  assert.equal(initialOnboardingState.schemaVersion, 1);
  assert.deepEqual([...onboardingSteps], ["meet_pet", "try_interaction", "start_first_focus"]);
  assert.ok(onboardingSteps.length <= 3);
  assert.deepEqual([...onboardingAskPriority], ["telemetry", "autostart", "rating"]);
  assert.deepEqual(onboardingThresholds, {
    telemetry: { launches: 2, focusCompleted: 1 },
    autostart: { launches: 3, focusCompleted: 3 },
    rating: { launches: 3, focusCompleted: 10, daysSinceFirstFocus: 7 },
  });
  assert.deepEqual(initialOnboardingState, {
    schemaVersion: 1,
    stage: "not_started",
    stepIndex: 0,
    launches: 0,
    focusCompleted: 0,
    firstFocusCompletedAtMs: null,
    askShownAtLaunch: null,
    askResponses: {},
  });
  assert.equal(chooseOnboardingPrompt(initialOnboardingState, {}), null);
});

test("the first launch enters onboarding and each advance moves to the next stable step", () => {
  let state = launched();
  assert.equal(state.stage, "in_progress");
  assert.equal(state.stepIndex, 0);
  assert.equal(state.launches, 1);
  assert.deepEqual(chooseOnboardingPrompt(state, {}), {
    kind: "step",
    stepId: "meet_pet",
    stepIndex: 0,
  });

  state = reduceOnboarding(state, { type: "advance" });
  assert.deepEqual(chooseOnboardingPrompt(state, {}), {
    kind: "step",
    stepId: "try_interaction",
    stepIndex: 1,
  });
  state = reduceOnboarding(state, { type: "advance" });
  assert.deepEqual(chooseOnboardingPrompt(state, {}), {
    kind: "step",
    stepId: "start_first_focus",
    stepIndex: 2,
  });

  const finished = reduceOnboarding(state, { type: "advance" });
  assert.equal(finished.stage, "completed");
  assert.equal(finished.stepIndex, onboardingSteps.length);
  assert.equal(finished.launches, 1);
  assert.equal(chooseOnboardingPrompt(finished, {}), null);
  assert.deepEqual(reduceOnboarding(finished, { type: "advance" }), finished);
  assert.deepEqual(reduceOnboarding(finished, { type: "skip_step" }), finished);
  assert.deepEqual(reduceOnboarding(finished, { type: "skip_all" }), finished);

  const relaunched = reduceOnboarding(finished, { type: "launch" });
  assert.equal(relaunched.launches, 2);
  assert.equal(relaunched.stage, "completed");
  assert.equal(relaunched.stepIndex, onboardingSteps.length);
});

test("a single step, the remaining steps, or the whole walkthrough can be skipped", () => {
  let state = reduceOnboarding(launched(), { type: "skip_step" });
  assert.equal(state.stage, "in_progress");
  assert.equal(state.stepIndex, 1);
  assert.equal(chooseOnboardingPrompt(state, {})?.stepId, "try_interaction");

  state = reduceOnboarding(state, { type: "skip_step" });
  assert.equal(chooseOnboardingPrompt(state, {})?.stepId, "start_first_focus");
  state = reduceOnboarding(state, { type: "skip_step" });
  assert.equal(state.stage, "skipped");
  assert.equal(state.stepIndex, onboardingSteps.length);
  assert.equal(chooseOnboardingPrompt(state, {}), null);

  const all = skipped();
  assert.equal(all.stage, "skipped");
  assert.equal(all.stepIndex, onboardingSteps.length);
  assert.equal(all.launches, 1);
  assert.equal(chooseOnboardingPrompt(all, {}), null);

  const finished = completed();
  assert.equal(finished.stage, "completed");
  assert.equal(finished.stepIndex, onboardingSteps.length);
  assert.equal(chooseOnboardingPrompt(finished, {}), null);
});

test("skipping never resets launches or focus progress and later focus still counts", () => {
  let state = reduceOnboarding(launched(), { type: "focus_completed", nowMs: 1000 });
  assert.equal(state.focusCompleted, 1);
  assert.equal(state.firstFocusCompletedAtMs, 1000);

  state = reduceOnboarding(state, { type: "skip_step" });
  assert.equal(state.launches, 1);
  assert.equal(state.focusCompleted, 1);
  assert.equal(state.firstFocusCompletedAtMs, 1000);
  assert.equal(chooseOnboardingPrompt(state, {})?.stepId, "try_interaction");

  state = reduceOnboarding(state, { type: "skip_all" });
  assert.equal(state.launches, 1);
  assert.equal(state.focusCompleted, 1);
  assert.equal(state.firstFocusCompletedAtMs, 1000);
  assert.equal(state.stage, "skipped");

  state = reduceOnboarding(state, { type: "focus_completed", nowMs: 2000 });
  assert.equal(state.focusCompleted, 2);
  assert.equal(state.firstFocusCompletedAtMs, 1000);
  assert.equal(chooseOnboardingPrompt(state, {}), null);

  // a skipped walkthrough never re-opens; the next launch may only ask by gate
  state = reduceOnboarding(state, { type: "launch" });
  assert.equal(state.launches, 2);
  assert.equal(state.stage, "skipped");
  assert.equal(state.stepIndex, onboardingSteps.length);
  assert.deepEqual(chooseOnboardingPrompt(state, {}), { kind: "ask", ask: "telemetry" });
});

test("the first launch never asks, even when the other counters are already high", () => {
  const first = terminal({ launches: 1, focusCompleted: 100, firstFocusCompletedAtMs: 0 });
  assert.deepEqual(eligibleOnboardingAsks(first, 100 * DAY_MS), []);
  assert.equal(chooseOnboardingPrompt(first, { nowMs: 100 * DAY_MS }), null);

  const mid = terminal({
    stage: "in_progress",
    stepIndex: 0,
    launches: 100,
    focusCompleted: 100,
    firstFocusCompletedAtMs: 0,
  });
  assert.deepEqual(eligibleOnboardingAsks(mid, 100 * DAY_MS), []);
  assert.deepEqual(chooseOnboardingPrompt(mid, { nowMs: 100 * DAY_MS }), {
    kind: "step",
    stepId: "meet_pet",
    stepIndex: 0,
  });
});

test("telemetry requires at least one completed focus and a second launch", () => {
  assert.deepEqual(
    eligibleOnboardingAsks(terminal({ launches: 2, focusCompleted: 0, firstFocusCompletedAtMs: null }), 0),
    [],
  );
  assert.deepEqual(
    eligibleOnboardingAsks(terminal({ launches: 1, focusCompleted: 5, firstFocusCompletedAtMs: 1 }), 0),
    [],
  );

  const exact = terminal({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 1 });
  assert.deepEqual(eligibleOnboardingAsks(exact, 0), ["telemetry"]);
  assert.deepEqual(chooseOnboardingPrompt(exact, { nowMs: 0 }), { kind: "ask", ask: "telemetry" });
});

test("autostart requires three launches and three completed focuses", () => {
  const telemetryAnswered = { telemetry: "declined" };

  assert.deepEqual(
    eligibleOnboardingAsks(
      terminal({ launches: 2, focusCompleted: 3, firstFocusCompletedAtMs: 1, askResponses: telemetryAnswered }),
      0,
    ),
    [],
  );
  assert.deepEqual(
    eligibleOnboardingAsks(
      terminal({ launches: 3, focusCompleted: 2, firstFocusCompletedAtMs: 1, askResponses: telemetryAnswered }),
      0,
    ),
    [],
  );

  const exact = terminal({
    launches: 3,
    focusCompleted: 3,
    firstFocusCompletedAtMs: 1,
    askResponses: telemetryAnswered,
  });
  assert.deepEqual(eligibleOnboardingAsks(exact, 0), ["autostart"]);
  assert.deepEqual(chooseOnboardingPrompt(exact, { nowMs: 0 }), { kind: "ask", ask: "autostart" });
});

test("rating requires ten focuses, three launches and seven full days since the first finish", () => {
  const earlierAnswered = { telemetry: "declined", autostart: "declined" };
  const first = 1_000_000;
  const now = first + 7 * DAY_MS;
  const base = {
    launches: 3,
    focusCompleted: 10,
    firstFocusCompletedAtMs: first,
    askResponses: earlierAnswered,
  };

  const exact = terminal(base);
  assert.deepEqual(eligibleOnboardingAsks(exact, now), ["rating"]);
  assert.deepEqual(chooseOnboardingPrompt(exact, { nowMs: now }), { kind: "ask", ask: "rating" });

  for (const nowMs of [first, first + Math.floor(6.999 * DAY_MS), now - 1]) {
    assert.deepEqual(eligibleOnboardingAsks(exact, nowMs), [], String(nowMs));
  }
  assert.deepEqual(eligibleOnboardingAsks(terminal({ ...base, focusCompleted: 9 }), now), []);
  assert.deepEqual(eligibleOnboardingAsks(terminal({ ...base, launches: 2 }), now), []);
  assert.deepEqual(eligibleOnboardingAsks(terminal({ ...base, firstFocusCompletedAtMs: null }), now), []);
  assert.deepEqual(eligibleOnboardingAsks(exact, undefined), []);
  assert.deepEqual(eligibleOnboardingAsks(exact, null), []);
  assert.equal(chooseOnboardingPrompt(exact, {}), null);
});

test("eligible asks follow the fixed telemetry, autostart, rating priority", () => {
  const first = 1000;
  const now = first + 7 * DAY_MS;
  const state = terminal({ launches: 3, focusCompleted: 10, firstFocusCompletedAtMs: first });

  assert.deepEqual(eligibleOnboardingAsks(state, now), ["telemetry", "autostart", "rating"]);
  assert.deepEqual(chooseOnboardingPrompt(state, { nowMs: now }), { kind: "ask", ask: "telemetry" });
  assert.deepEqual(eligibleOnboardingAsks(respond(state, "telemetry", "declined"), now), [
    "autostart",
    "rating",
  ]);
  assert.deepEqual(eligibleOnboardingAsks(respond(state, "telemetry", "accepted"), now), [
    "autostart",
    "rating",
  ]);
  assert.deepEqual(eligibleOnboardingAsks(respond(state, "autostart", "declined"), now), [
    "telemetry",
    "rating",
  ]);
});

test("at most one ask is shown per launch and declined asks never return", () => {
  const first = 1000;
  const now = first + 7 * DAY_MS;
  let state = terminal({ launches: 3, focusCompleted: 10, firstFocusCompletedAtMs: first });

  const shown = [];
  for (let index = 0; index < 3; index += 1) {
    const prompt = chooseOnboardingPrompt(state, { nowMs: now });
    assert.ok(prompt && prompt.kind === "ask");
    shown.push(prompt.ask);

    state = reduceOnboarding(state, { type: "ask_shown", ask: prompt.ask });
    assert.equal(state.askShownAtLaunch, state.launches);
    assert.equal(chooseOnboardingPrompt(state, { nowMs: now }), null, "one ask per launch");

    state = reduceOnboarding(state, { type: "ask_response", ask: prompt.ask, response: "declined" });
    assert.equal(chooseOnboardingPrompt(state, { nowMs: now }), null, "still blocked this launch");
    state = reduceOnboarding(state, { type: "launch" });
  }

  assert.deepEqual(shown, ["telemetry", "autostart", "rating"]);
  assert.equal(state.launches, 6);
  assert.deepEqual(eligibleOnboardingAsks(state, now), []);
  assert.equal(chooseOnboardingPrompt(state, { nowMs: now }), null);
});

test("accepted asks also retire forever and survive a persistence round trip", () => {
  let state = terminal({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 });
  assert.deepEqual(chooseOnboardingPrompt(state, {}), { kind: "ask", ask: "telemetry" });
  state = reduceOnboarding(state, { type: "ask_shown", ask: "telemetry" });
  state = reduceOnboarding(state, { type: "ask_response", ask: "telemetry", response: "accepted" });
  assert.equal(state.askResponses.telemetry, "accepted");

  let relaunched = state;
  for (let index = 0; index < 6; index += 1) {
    relaunched = reduceOnboarding(relaunched, { type: "launch" });
    assert.equal(chooseOnboardingPrompt(relaunched, {}), null);
  }
  assert.equal(relaunched.launches, 8);

  const restored = normalizeOnboardingState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored, state);
  assert.equal(restored.askResponses.telemetry, "accepted");
  for (let index = 0; index < 3; index += 1) {
    relaunched = reduceOnboarding(relaunched, { type: "launch" });
    assert.equal(chooseOnboardingPrompt(relaunched, {}), null);
  }
});

test("a declined ask is preserved, cannot be overwritten and never comes back", () => {
  let state = terminal({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 });
  state = reduceOnboarding(state, { type: "ask_shown", ask: "telemetry" });
  state = reduceOnboarding(state, { type: "ask_response", ask: "telemetry", response: "declined" });

  for (let index = 0; index < 6; index += 1) {
    state = reduceOnboarding(state, { type: "launch" });
  }
  assert.equal(chooseOnboardingPrompt(state, {}), null);
  assert.equal(state.askResponses.telemetry, "declined");

  const restored = normalizeOnboardingState(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.askResponses.telemetry, "declined");
  assert.equal(chooseOnboardingPrompt(restored, {}), null);

  assert.deepEqual(respond(state, "telemetry", "accepted"), state);
  assert.deepEqual(respond(state, "telemetry", "maybe"), state);
  assert.deepEqual(respond(state, "unknown", "declined"), state);
});

test("silent focus, hidden, unknown, running focus, pending reminders and suppressed all block prompts", () => {
  const stepState = launched();
  const askState = terminal({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 });
  const blocked = [
    { suppressed: true },
    { hidden: true },
    { unknown: true },
    { focusRunning: true },
    { reminderPending: true },
    { silent_focus: true },
  ];

  for (const context of blocked) {
    assert.equal(chooseOnboardingPrompt(stepState, context), null, JSON.stringify(context));
    assert.equal(chooseOnboardingPrompt(askState, context), null, JSON.stringify(context));
  }

  const clear = {
    suppressed: false,
    hidden: false,
    unknown: false,
    focusRunning: false,
    reminderPending: false,
    silent_focus: false,
  };
  assert.deepEqual(chooseOnboardingPrompt(stepState, clear), {
    kind: "step",
    stepId: "meet_pet",
    stepIndex: 0,
  });
  assert.deepEqual(chooseOnboardingPrompt(askState, clear), { kind: "ask", ask: "telemetry" });

  // an omitted, null or non-object context is unknown and fails closed
  assert.equal(chooseOnboardingPrompt(stepState), null);
  assert.equal(chooseOnboardingPrompt(stepState, null), null);
  assert.equal(chooseOnboardingPrompt(stepState, "idle"), null);
  assert.equal(chooseOnboardingPrompt(askState, 42), null);

  // suppression never changes stored progress or the chosen prompt
  const before = JSON.stringify(askState);
  chooseOnboardingPrompt(askState, { suppressed: true });
  assert.equal(JSON.stringify(askState), before);
  assert.deepEqual(chooseOnboardingPrompt(askState, {}), { kind: "ask", ask: "telemetry" });
});

test("prompts expose only stable ids and indices, never user-visible copy", () => {
  const step = chooseOnboardingPrompt(launched(), {});
  assert.ok(step);
  assert.deepEqual(Object.keys(step).sort(), ["kind", "stepId", "stepIndex"]);

  const ask = chooseOnboardingPrompt(
    terminal({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 0 }),
    {},
  );
  assert.ok(ask);
  assert.deepEqual(Object.keys(ask).sort(), ["ask", "kind"]);
  assert.equal(/[\u4e00-\u9fff]/.test(JSON.stringify([step, ask])), false);
});

test("normalize falls back to the default state for corrupt, incomplete and unknown-version values", () => {
  const invalidValues = [
    undefined,
    null,
    0,
    "state",
    [],
    {},
    { schemaVersion: 2, launches: 50, stage: "completed" },
    { schemaVersion: "1", launches: 50, stage: "completed" },
    { schemaVersion: 1, stage: "someday", launches: 50 },
    { schemaVersion: 1, stage: null, launches: 50 },
  ];
  for (const value of invalidValues) {
    assert.deepEqual(normalizeOnboardingState(value), initialOnboardingState, JSON.stringify(value));
  }

  // fresh owned objects, so a caller cannot mutate the exported initial state
  const first = normalizeOnboardingState(initialOnboardingState);
  assert.notEqual(first, initialOnboardingState);
  assert.notEqual(first.askResponses, initialOnboardingState.askResponses);
});

test("normalize keeps valid same-version progress and repairs out-of-range fields", () => {
  const valid = {
    schemaVersion: 1,
    stage: "completed",
    stepIndex: 0,
    launches: 5,
    focusCompleted: 12,
    firstFocusCompletedAtMs: 123456,
    askShownAtLaunch: 5,
    askResponses: { telemetry: "declined", autostart: "accepted", rating: "declined" },
  };
  const normalized = normalizeOnboardingState(valid);
  assert.equal(normalized.stepIndex, onboardingSteps.length);
  assert.equal(normalized.launches, 5);
  assert.equal(normalized.focusCompleted, 12);
  assert.equal(normalized.firstFocusCompletedAtMs, 123456);
  assert.equal(normalized.askShownAtLaunch, 5);
  assert.deepEqual(normalized.askResponses, valid.askResponses);
  assert.equal(chooseOnboardingPrompt(normalized, {}), null);

  const clamped = normalizeOnboardingState({
    ...valid,
    stage: "skipped",
    launches: -4,
    focusCompleted: Number.NaN,
    firstFocusCompletedAtMs: -1,
    askShownAtLaunch: 99,
    askResponses: { telemetry: "declined", autostart: "maybe", rating: 42, extra: "accepted" },
  });
  assert.equal(clamped.stage, "skipped");
  assert.equal(clamped.launches, 0);
  assert.equal(clamped.focusCompleted, 0);
  assert.equal(clamped.firstFocusCompletedAtMs, null);
  assert.equal(clamped.askShownAtLaunch, null);
  assert.equal(clamped.stepIndex, onboardingSteps.length);
  assert.deepEqual(clamped.askResponses, { telemetry: "declined" });

  const fractional = normalizeOnboardingState({ ...valid, launches: 3.9, focusCompleted: Infinity });
  assert.equal(fractional.launches, 3);
  assert.equal(fractional.focusCompleted, 0);
  assert.equal(fractional.firstFocusCompletedAtMs, null);
  assert.equal(fractional.askShownAtLaunch, null);

  assert.equal(normalizeOnboardingState({ ...valid, stage: "in_progress", stepIndex: 99 }).stepIndex, 0);
  assert.equal(normalizeOnboardingState({ ...valid, stage: "in_progress", stepIndex: 1 }).stepIndex, 1);
  assert.equal(normalizeOnboardingState({ ...valid, stage: "not_started", stepIndex: 2 }).stepIndex, 0);

  const huge = normalizeOnboardingState({
    ...valid,
    launches: Number.MAX_VALUE,
    focusCompleted: Number.POSITIVE_INFINITY,
  });
  assert.equal(huge.launches, Number.MAX_SAFE_INTEGER);
  assert.equal(huge.focusCompleted, 0);
});

test("normalize never throws on hostile shapes and returns owned defaults", () => {
  const hostile = {};
  Object.defineProperty(hostile, "schemaVersion", {
    get() {
      throw new Error("boom");
    },
  });
  assert.deepEqual(normalizeOnboardingState(hostile), initialOnboardingState);

  const nullPrototype = Object.assign(Object.create(null), {
    schemaVersion: 1,
    stage: "completed",
    stepIndex: 3,
    launches: 2,
    focusCompleted: 1,
    firstFocusCompletedAtMs: 0,
    askShownAtLaunch: null,
    askResponses: Object.create(null),
  });
  const result = normalizeOnboardingState(nullPrototype);
  assert.equal(result.stage, "completed");
  assert.deepEqual(result.askResponses, {});

  assert.deepEqual(normalizeOnboardingState(() => {}), initialOnboardingState);
  assert.deepEqual(normalizeOnboardingState(Symbol("state")), initialOnboardingState);
});

test("state round-trips through JSON, inputs stay frozen and results are deterministic", () => {
  const first = 1000;
  let state = terminal({
    launches: 4,
    focusCompleted: 10,
    firstFocusCompletedAtMs: first,
    askResponses: { telemetry: "declined" },
  });
  state = reduceOnboarding(state, { type: "ask_shown", ask: "autostart" });

  const frozen = deepFreeze(JSON.parse(JSON.stringify(state)));
  const context = deepFreeze({ nowMs: first + 7 * DAY_MS });

  assert.deepEqual(normalizeOnboardingState(frozen), frozen);
  assert.equal(chooseOnboardingPrompt(frozen, context), null);

  const nextLaunch = reduceOnboarding(frozen, { type: "launch" });
  assert.equal(nextLaunch.launches, 5);
  assert.deepEqual(chooseOnboardingPrompt(nextLaunch, context), { kind: "ask", ask: "autostart" });
  assert.deepEqual(chooseOnboardingPrompt(nextLaunch, context), { kind: "ask", ask: "autostart" });

  const before = JSON.stringify(frozen);
  reduceOnboarding(frozen, { type: "advance" });
  reduceOnboarding(frozen, { type: "focus_completed", nowMs: 5000 });
  reduceOnboarding(frozen, { type: "ask_response", ask: "rating", response: "declined" });
  chooseOnboardingPrompt(frozen, context);
  assert.equal(JSON.stringify(frozen), before);
  assert.equal(JSON.stringify(context), JSON.stringify({ nowMs: first + 7 * DAY_MS }));

  let replay = JSON.parse(JSON.stringify(state));
  replay = reduceOnboarding(replay, { type: "launch" });
  assert.deepEqual(chooseOnboardingPrompt(replay, context), chooseOnboardingPrompt(nextLaunch, context));
});

test("malformed events are ignored and counters never go backwards", () => {
  let state = terminal({ launches: 3, focusCompleted: 3, firstFocusCompletedAtMs: 500 });
  state = reduceOnboarding(state, { type: "focus_completed", nowMs: 1000 });
  assert.equal(state.focusCompleted, 4);
  assert.equal(state.firstFocusCompletedAtMs, 500);

  for (const nowMs of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -1,
    "1000",
    null,
    undefined,
  ]) {
    assert.deepEqual(reduceOnboarding(state, { type: "focus_completed", nowMs }), state);
  }
  for (const event of [
    null,
    undefined,
    {},
    { type: "nope" },
    { type: "advance", extra: true },
    { type: "skip_all", extra: true },
  ]) {
    assert.deepEqual(reduceOnboarding(state, event), state);
  }
  assert.deepEqual(reduceOnboarding(state, { type: "ask_shown", ask: "unknown" }), state);
  assert.deepEqual(
    reduceOnboarding(state, { type: "ask_response", ask: "telemetry", response: "maybe" }),
    state,
  );
  assert.deepEqual(
    reduceOnboarding(state, { type: "ask_response", ask: "unknown", response: "accepted" }),
    state,
  );

  // epoch zero is a legitimate first-focus timestamp
  const zero = reduceOnboarding(launched(), { type: "focus_completed", nowMs: 0 });
  assert.equal(zero.focusCompleted, 1);
  assert.equal(zero.firstFocusCompletedAtMs, 0);

  // guide transitions before a launch and after completion are no-ops
  assert.deepEqual(reduceOnboarding(initialOnboardingState, { type: "skip_all" }), initialOnboardingState);
  assert.deepEqual(reduceOnboarding(initialOnboardingState, { type: "skip_step" }), initialOnboardingState);
  assert.deepEqual(reduceOnboarding(initialOnboardingState, { type: "advance" }), initialOnboardingState);

  // the reducer repairs a corrupt state instead of throwing
  const recovered = reduceOnboarding(null, { type: "launch" });
  assert.equal(recovered.stage, "in_progress");
  assert.equal(recovered.launches, 1);
});

test("the source stays pure: no imports, host APIs, timers or user-visible copy", async () => {
  const source = await readFile(new URL("../src/onboarding.ts", import.meta.url), "utf8");

  assert.equal(/^\s*import\b/m.test(source), false);
  for (const forbidden of [
    "Date.now",
    "new Date",
    "performance.now",
    "setTimeout",
    "setInterval",
    "requestAnimationFrame",
    "localStorage",
    "sessionStorage",
    "document.",
    "window.",
    "fetch(",
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
  assert.equal(
    /[\u4e00-\u9fff]/.test(source),
    false,
    "user-facing copy must stay outside this module",
  );
});
