import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  chooseOnboardingPrompt,
  initialOnboardingState,
  normalizeOnboardingState,
  onboardingSteps,
  reduceOnboarding,
} from "../src/onboarding.ts";
import { gateOnboardingPrompt, quietHoursActive } from "../src/onboardingGate.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const ALL_ASKS = ["telemetry", "autostart", "rating"];
const SUPPRESSION_CODES = [
  "missing_state",
  "stores_not_ready",
  "dismissed",
  "timer_busy",
  "reminder_pending",
  "hidden",
  "quiet_hours",
  "nag_limit",
  "ask_not_actionable",
];

/** Build a walkthrough-finished state with the counters a test needs. */
function completed(overrides = {}) {
  return normalizeOnboardingState({
    ...initialOnboardingState,
    stage: "completed",
    stepIndex: onboardingSteps.length,
    ...overrides,
  });
}

function launched() {
  return reduceOnboarding(initialOnboardingState, { type: "launch" });
}

function finishWalkthrough() {
  let state = launched();
  for (let index = 0; index < onboardingSteps.length; index += 1) {
    state = reduceOnboarding(state, { type: "advance" });
  }
  return state;
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

const RATING_FIRST = 1000;
const NOW = RATING_FIRST + 7 * DAY_MS;

/** A host snapshot where every guard is clear and every ask is allowlisted. */
function cleanEnv(overrides = {}) {
  return {
    storesReady: true,
    dismissed: false,
    timerStatus: "ready",
    timerPhase: "focus",
    reminderPending: false,
    hidden: false,
    quietHoursActive: false,
    launchesOverNagLimit: false,
    allowedAsks: ALL_ASKS,
    nowMs: NOW,
    ...overrides,
  };
}

/** Same contract as the App effect: the caller computes the nag flag. */
function envFor(state, overrides = {}) {
  return {
    ...cleanEnv(overrides),
    launchesOverNagLimit: Boolean(state && state.stage === "in_progress" && state.launches > 3),
  };
}

/** The inline App.tsx decision this module replaces, kept here to prove parity. */
function appWouldShow(state, env) {
  if (!state || !env.storesReady) return null;
  const prompt = chooseOnboardingPrompt(state, {
    nowMs: env.nowMs,
    focusRunning: env.timerStatus === "running",
    reminderPending: env.reminderPending,
    hidden: env.hidden,
    suppressed:
      (state.stage === "in_progress" && state.launches > 3) ||
      env.dismissed ||
      env.timerStatus === "paused" ||
      env.timerStatus === "completed" ||
      env.quietHoursActive ||
      !env.storesReady,
  });
  if (!prompt) return null;
  if (prompt.kind === "ask" && !env.allowedAsks.includes(prompt.ask)) return null;
  return prompt;
}

/** Representative states: not started, every step, terminal stages and asks. */
function buildStates() {
  let nagCandidate = launched();
  for (let index = 0; index < 3; index += 1) {
    nagCandidate = reduceOnboarding(nagCandidate, { type: "launch" });
  }
  let firstFocus = finishWalkthrough();
  return {
    none: null,
    notStarted: initialOnboardingState,
    step0: launched(),
    step1: reduceOnboarding(launched(), { type: "advance" }),
    doneFirstLaunch: firstFocus,
    skippedFirstLaunch: reduceOnboarding(launched(), { type: "skip_all" }),
    telemetryReady: completed({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 }),
    autostartReady: completed({
      launches: 3,
      focusCompleted: 3,
      firstFocusCompletedAtMs: 100,
      askResponses: { telemetry: "declined" },
    }),
    ratingReady: completed({
      launches: 3,
      focusCompleted: 10,
      firstFocusCompletedAtMs: RATING_FIRST,
      askResponses: { telemetry: "declined", autostart: "declined" },
    }),
    askShownThisLaunch: reduceOnboarding(
      completed({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 }),
      { type: "ask_shown", ask: "telemetry" },
    ),
    nagCandidate,
  };
}

const states = buildStates();

test("the result shape is stable and null suppressedBy means the prompt may appear", () => {
  const step = gateOnboardingPrompt({ state: states.step0, ...cleanEnv() });
  assert.deepEqual(Object.keys(step).sort(), ["prompt", "suppressedBy"]);
  assert.equal(step.suppressedBy, null);
  assert.deepEqual(step.prompt, { kind: "step", stepId: "meet_pet", stepIndex: 0 });

  const ask = gateOnboardingPrompt({ state: states.telemetryReady, ...cleanEnv() });
  assert.equal(ask.suppressedBy, null);
  assert.deepEqual(ask.prompt, { kind: "ask", ask: "telemetry" });

  assert.equal(step.prompt === null, false);
  assert.equal(ask.prompt === null, false);
});

test("the gate mirrors the App effect decision for every state and host guard", () => {
  const guards = [
    { name: "clean", overrides: () => ({}) },
    { name: "dismissed", overrides: () => ({ dismissed: true }) },
    { name: "stores not ready", overrides: () => ({ storesReady: false }) },
    { name: "timer paused", overrides: () => ({ timerStatus: "paused" }) },
    { name: "timer completed", overrides: () => ({ timerStatus: "completed" }) },
    { name: "focus running", overrides: () => ({ timerStatus: "running", timerPhase: "focus" }) },
    { name: "reminder pending", overrides: () => ({ reminderPending: true }) },
    { name: "hidden", overrides: () => ({ hidden: true }) },
    { name: "quiet hours", overrides: () => ({ quietHoursActive: true }) },
    { name: "autostart only", overrides: () => ({ allowedAsks: ["autostart"] }) },
    { name: "no clock", overrides: () => ({ nowMs: Number.NaN }) },
  ];

  let compared = 0;
  for (const [name, state] of Object.entries(states)) {
    for (const guard of guards) {
      const env = envFor(state, guard.overrides());
      const expected = appWouldShow(state, env);
      const actual = gateOnboardingPrompt({ state, ...env });
      assert.deepEqual(actual.prompt, expected, `${name} / ${guard.name}`);
      if (actual.prompt === null) {
        assert.ok(actual.suppressedBy, `${name} / ${guard.name} needs a diagnostic code`);
      } else {
        assert.equal(actual.suppressedBy, null, `${name} / ${guard.name} must be allowed`);
      }
      compared += 1;
    }
  }
  assert.equal(compared, Object.keys(states).length * guards.length);
});

test("every host guard suppresses with its documented code", () => {
  const stepState = states.step0;
  const askState = states.telemetryReady;
  const samples = [
    { code: "missing_state", overrides: { state: null } },
    { code: "stores_not_ready", overrides: { storesReady: false } },
    { code: "dismissed", overrides: { dismissed: true } },
    { code: "timer_busy", overrides: { timerStatus: "paused" } },
    { code: "timer_busy", overrides: { timerStatus: "completed" } },
    { code: "timer_busy", overrides: { timerStatus: "running" } },
    { code: "reminder_pending", overrides: { reminderPending: true } },
    { code: "hidden", overrides: { hidden: true } },
    { code: "quiet_hours", overrides: { quietHoursActive: true } },
    { code: "nag_limit", overrides: { launchesOverNagLimit: true } },
    { code: "ask_not_actionable", overrides: { allowedAsks: ["autostart"] } },
  ];

  const observed = new Set();
  for (const sample of samples) {
    const state = sample.overrides.state === null ? null : askState;
    const result = gateOnboardingPrompt({ state, ...cleanEnv(sample.overrides) });
    assert.equal(result.prompt, null, JSON.stringify(sample.overrides));
    assert.equal(result.suppressedBy, sample.code, JSON.stringify(sample.overrides));
    observed.add(result.suppressedBy);
    // the step state that would otherwise show a guide card is blocked too
    if (sample.overrides.state !== null && sample.code !== "ask_not_actionable") {
      const stepResult = gateOnboardingPrompt({ state: stepState, ...cleanEnv(sample.overrides) });
      assert.equal(stepResult.prompt, null, JSON.stringify(sample.overrides));
      assert.equal(stepResult.suppressedBy, sample.code, JSON.stringify(sample.overrides));
    }
  }
  assert.deepEqual([...observed].sort(), [...SUPPRESSION_CODES].sort(), "all documented codes are reachable");

  // every guard also blocks an ask that would otherwise be eligible
  for (const overrides of [
    { storesReady: false },
    { dismissed: true },
    { timerStatus: "paused" },
    { timerStatus: "completed" },
    { timerStatus: "running" },
    { reminderPending: true },
    { hidden: true },
    { quietHoursActive: true },
    { launchesOverNagLimit: true },
  ]) {
    const result = gateOnboardingPrompt({ state: askState, ...cleanEnv(overrides) });
    assert.equal(result.prompt, null, JSON.stringify(overrides));
    assert.ok(result.suppressedBy, JSON.stringify(overrides));
  }
});

test("the guard order is fixed when several suppressions hold at once", () => {
  const all = {
    storesReady: false,
    dismissed: true,
    timerStatus: "paused",
    reminderPending: true,
    hidden: true,
    quietHoursActive: true,
    launchesOverNagLimit: true,
  };
  const cases = [
    [all, "stores_not_ready"],
    [{ ...all, storesReady: true }, "dismissed"],
    [{ ...all, storesReady: true, dismissed: false }, "timer_busy"],
    [{ ...all, storesReady: true, dismissed: false, timerStatus: "ready" }, "reminder_pending"],
    [{ ...all, storesReady: true, dismissed: false, timerStatus: "ready", reminderPending: false }, "hidden"],
    [{ ...all, storesReady: true, dismissed: false, timerStatus: "ready", reminderPending: false, hidden: false }, "quiet_hours"],
    [{ ...all, storesReady: true, dismissed: false, timerStatus: "ready", reminderPending: false, hidden: false, quietHoursActive: false }, "nag_limit"],
  ];
  for (const [overrides, code] of cases) {
    const result = gateOnboardingPrompt({ state: states.telemetryReady, ...cleanEnv(overrides) });
    assert.equal(result.prompt, null, JSON.stringify(overrides));
    assert.equal(result.suppressedBy, code, JSON.stringify(overrides));
  }
});

test("the walkthrough steps appear while the gate is clear", () => {
  let state = launched();
  for (let stepIndex = 0; stepIndex < onboardingSteps.length; stepIndex += 1) {
    const result = gateOnboardingPrompt({ state, ...cleanEnv() });
    assert.equal(result.suppressedBy, null);
    assert.deepEqual(result.prompt, {
      kind: "step",
      stepId: onboardingSteps[stepIndex],
      stepIndex,
    });
    state = reduceOnboarding(state, { type: "advance" });
  }

  // a finished walkthrough on its first launch has nothing to ask yet
  const finished = gateOnboardingPrompt({ state, ...cleanEnv() });
  assert.equal(finished.prompt, null);
  assert.ok(finished.suppressedBy);
});

test("asks appear only when the caller allowlists them", () => {
  const telemetry = gateOnboardingPrompt({ state: states.telemetryReady, ...cleanEnv() });
  assert.deepEqual(telemetry.prompt, { kind: "ask", ask: "telemetry" });
  assert.equal(telemetry.suppressedBy, null);

  for (const allowedAsks of [[], ["autostart"], ["rating"], ["autostart", "rating"]]) {
    const result = gateOnboardingPrompt({
      state: states.telemetryReady,
      ...cleanEnv({ allowedAsks }),
    });
    assert.equal(result.prompt, null, JSON.stringify(allowedAsks));
    assert.equal(result.suppressedBy, "ask_not_actionable", JSON.stringify(allowedAsks));
  }

  // an empty allowlist only hides asks, never the walkthrough itself
  const step = gateOnboardingPrompt({ state: states.step0, ...cleanEnv({ allowedAsks: [] }) });
  assert.equal(step.suppressedBy, null);
  assert.deepEqual(step.prompt, { kind: "step", stepId: "meet_pet", stepIndex: 0 });

  // autostart is the only ask the host can act on today, so it can stand alone
  const autostart = gateOnboardingPrompt({ state: states.autostartReady, ...cleanEnv({ allowedAsks: ["autostart"] }) });
  assert.equal(autostart.suppressedBy, null);
  assert.deepEqual(autostart.prompt, { kind: "ask", ask: "autostart" });

  // rating additionally needs a usable caller clock
  const rating = gateOnboardingPrompt({ state: states.ratingReady, ...cleanEnv({ allowedAsks: ["rating"] }) });
  assert.equal(rating.suppressedBy, null);
  assert.deepEqual(rating.prompt, { kind: "ask", ask: "rating" });
  const noClock = gateOnboardingPrompt({ state: states.ratingReady, ...cleanEnv({ allowedAsks: ["rating"], nowMs: Number.NaN }) });
  assert.equal(noClock.prompt, null);
  assert.equal(noClock.suppressedBy, "ask_not_actionable");
});

test("an ask already shown this launch and a state without a launch are unavailable", () => {
  const shown = gateOnboardingPrompt({ state: states.askShownThisLaunch, ...cleanEnv() });
  assert.equal(shown.prompt, null);
  assert.equal(shown.suppressedBy, "ask_not_actionable");

  const fresh = gateOnboardingPrompt({ state: states.notStarted, ...cleanEnv() });
  assert.equal(fresh.prompt, null);
  assert.equal(fresh.suppressedBy, "ask_not_actionable");
});

test("the nag limit is the caller's lever, not something the gate recomputes", () => {
  const withFlag = gateOnboardingPrompt({ state: states.nagCandidate, ...cleanEnv({ launchesOverNagLimit: true }) });
  assert.equal(withFlag.prompt, null);
  assert.equal(withFlag.suppressedBy, "nag_limit");

  // launches = 4 and still in progress: the host formula would suppress, so the
  // caller must pass true here; with a clear flag the gate shows the step again.
  const withoutFlag = gateOnboardingPrompt({ state: states.nagCandidate, ...cleanEnv({ launchesOverNagLimit: false }) });
  assert.equal(withoutFlag.suppressedBy, null);
  assert.equal(withoutFlag.prompt.kind, "step");
});

test("quietHoursActive handles midnight windows, inclusive starts and exclusive ends", () => {
  // a window crossing midnight: 23:00 -> 07:00
  assert.equal(quietHoursActive(23 * 60, 23 * 60, 7 * 60), true);
  assert.equal(quietHoursActive(0, 23 * 60, 7 * 60), true, "00:00 is inside");
  assert.equal(quietHoursActive(1439, 23 * 60, 7 * 60), true, "23:59 is inside");
  assert.equal(quietHoursActive(6 * 60 + 59, 23 * 60, 7 * 60), true);
  assert.equal(quietHoursActive(7 * 60, 23 * 60, 7 * 60), false, "the end is exclusive");
  assert.equal(quietHoursActive(10 * 60, 23 * 60, 7 * 60), false);

  // a same-day window: 07:00 -> 23:00
  assert.equal(quietHoursActive(7 * 60, 7 * 60, 23 * 60), true, "the start is inclusive");
  assert.equal(quietHoursActive(0, 7 * 60, 23 * 60), false, "00:00 is before a same-day start");
  assert.equal(quietHoursActive(10 * 60, 7 * 60, 23 * 60), true);
  assert.equal(quietHoursActive(1439, 7 * 60, 23 * 60), false, "23:59 is after the same-day end");
  assert.equal(quietHoursActive(23 * 60, 7 * 60, 23 * 60), false);

  // an undefined window (start === end) is never active
  assert.equal(quietHoursActive(0, 0, 0), false);
  assert.equal(quietHoursActive(600, 600, 600), false);
  assert.equal(quietHoursActive(1439, 23 * 60, 23 * 60), false);

  // non-finite input cannot define a window and never throws
  for (const [current, start, end] of [
    [Number.NaN, 0, 60],
    [600, Number.NaN, 60],
    [600, 0, Number.POSITIVE_INFINITY],
    [undefined, 0, 60],
    ["600", 0, 60],
    [600, "0", 60],
  ]) {
    assert.equal(quietHoursActive(current, start, end), false, JSON.stringify([current, start, end]));
  }

  // the gate consumes the pre-computed flag
  const active = gateOnboardingPrompt({ state: states.step0, ...cleanEnv({ quietHoursActive: true }) });
  assert.equal(active.prompt, null);
  assert.equal(active.suppressedBy, "quiet_hours");
});

test("hostile or partial input never throws and fails closed where it must", () => {
  for (const value of [undefined, null, 42, "idle", [], {}, { state: "not-a-state" }]) {
    assert.doesNotThrow(() => gateOnboardingPrompt(value), JSON.stringify(value));
    const result = gateOnboardingPrompt(value);
    assert.equal(result.prompt, null, JSON.stringify(value));
    assert.equal(result.suppressedBy, "missing_state", JSON.stringify(value));
  }

  // unknown or missing timer status fails closed with timer_busy
  for (const timerStatus of ["sleeping", "", null, undefined, 7]) {
    const result = gateOnboardingPrompt({ state: states.step0, ...cleanEnv({ timerStatus }) });
    assert.equal(result.prompt, null, String(timerStatus));
    assert.equal(result.suppressedBy, "timer_busy", String(timerStatus));
  }

  // timerPhase is carried but never changes the decision
  for (const timerPhase of ["siesta", "long_break", null, undefined, 7]) {
    const result = gateOnboardingPrompt({ state: states.step0, ...cleanEnv({ timerPhase }) });
    assert.equal(result.suppressedBy, null, String(timerPhase));
    assert.equal(result.prompt.kind, "step", String(timerPhase));
  }

  // a malformed allowlist blocks asks instead of leaking one
  for (const allowedAsks of [null, undefined, "autostart", 42, [null], ["unknown"]]) {
    const result = gateOnboardingPrompt({ state: states.telemetryReady, ...cleanEnv({ allowedAsks }) });
    assert.equal(result.prompt, null, JSON.stringify(allowedAsks));
    assert.equal(result.suppressedBy, "ask_not_actionable", JSON.stringify(allowedAsks));
  }

  // readiness must be literally true
  for (const storesReady of [false, undefined, null, 1, "true"]) {
    const result = gateOnboardingPrompt({ state: states.step0, ...cleanEnv({ storesReady }) });
    assert.equal(result.prompt, null, String(storesReady));
    assert.equal(result.suppressedBy, "stores_not_ready", String(storesReady));
  }

  // truthy guards suppress, falsy guards do not
  for (const field of ["dismissed", "reminderPending", "hidden", "quietHoursActive", "launchesOverNagLimit"]) {
    for (const value of [true, 1, "yes"]) {
      const result = gateOnboardingPrompt({ state: states.step0, ...cleanEnv({ [field]: value }) });
      assert.equal(result.prompt, null, `${field}=${String(value)}`);
      assert.ok(result.suppressedBy, `${field}=${String(value)}`);
    }
    for (const value of [false, 0, null, ""]) {
      const result = gateOnboardingPrompt({ state: states.step0, ...cleanEnv({ [field]: value }) });
      assert.equal(result.suppressedBy, null, `${field}=${String(value)}`);
      assert.equal(result.prompt.kind, "step", `${field}=${String(value)}`);
    }
  }

  // non-finite clocks leave clock-free asks alone and close the rating ask
  for (const nowMs of [Number.NaN, Number.POSITIVE_INFINITY, "now", null]) {
    const telemetry = gateOnboardingPrompt({ state: states.telemetryReady, ...cleanEnv({ nowMs }) });
    assert.deepEqual(telemetry.prompt, { kind: "ask", ask: "telemetry" }, String(nowMs));
    const rating = gateOnboardingPrompt({ state: states.ratingReady, ...cleanEnv({ allowedAsks: ["rating"], nowMs }) });
    assert.equal(rating.prompt, null, String(nowMs));
    assert.equal(rating.suppressedBy, "ask_not_actionable", String(nowMs));
  }
});

test("the gate never mutates its input, the state or the allowlist", () => {
  const state = deepFreeze(completed({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 }));
  const allowedAsks = deepFreeze([...ALL_ASKS]);
  const input = deepFreeze({ state, ...cleanEnv({ allowedAsks }) });
  const before = JSON.stringify(input);

  const first = gateOnboardingPrompt(input);
  assert.deepEqual(first.prompt, { kind: "ask", ask: "telemetry" });
  assert.equal(first.suppressedBy, null);

  const second = gateOnboardingPrompt(input);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(input), before);

  // a completed walkthrough still owns a fresh response map after the call
  const restored = normalizeOnboardingState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored, state);
  assert.deepEqual(chooseOnboardingPrompt(state, { nowMs: NOW }), { kind: "ask", ask: "telemetry" });
});

test("the source stays pure and depends only on the state machine module", async () => {
  const source = await readFile(new URL("../src/onboardingGate.ts", import.meta.url), "utf8");

  for (const [name, pattern] of [
    ["Date.now", /Date\.now/],
    ["new Date", /new Date/],
    ["performance.now", /performance\.now/],
    ["setTimeout", /setTimeout/],
    ["setInterval", /setInterval/],
    ["requestAnimationFrame", /requestAnimationFrame/],
    ["localStorage", /localStorage/],
    ["sessionStorage", /sessionStorage/],
    ["document host API", /\bdocument\.\w/],
    ["window host API", /\bwindow\.\w/],
    ["fetch", /\bfetch\(/],
    ["invoke", /\binvoke\(/],
  ]) {
    assert.equal(pattern.test(source), false, `unexpected ${name}`);
  }
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "diagnostic codes and comments stay English");

  const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual([...new Set(imports)].sort(), ["./onboarding.ts"]);
});
