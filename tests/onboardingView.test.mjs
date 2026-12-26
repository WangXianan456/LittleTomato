import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  chooseOnboardingPrompt,
  initialOnboardingState,
  normalizeOnboardingState,
  onboardingAskPriority,
  onboardingSteps,
  reduceOnboarding,
} from "../src/onboarding.ts";
import { onboardingUiLines } from "../src/lines.ts";
import {
  onboardingStepCopy,
  onboardingView,
  onboardingViewForState,
} from "../src/onboardingView.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Build a walkthrough-finished state with the counters a test needs. */
function terminal(overrides = {}) {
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

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

const stepKeys = ["body", "kind", "primaryLabel", "progress", "secondaryLabel", "stepCount", "stepIndex", "title"];
const askKeys = ["acceptLabel", "ask", "declineLabel", "kind", "question"];

test("every step copy comes from the registered onboardingUiLines table", () => {
  for (const stepId of onboardingSteps) {
    const copy = onboardingStepCopy(stepId);
    assert.deepEqual(copy, {
      title: onboardingUiLines.steps[stepId].title,
      body: onboardingUiLines.steps[stepId].body,
    });
    assert.deepEqual(Object.keys(copy).sort(), ["body", "title"]);
    assert.notEqual(copy, onboardingUiLines.steps[stepId], "a fresh object protects the content table");
  }
});

test("the three step views carry title, body, even progress and button labels", () => {
  const progresses = [];
  onboardingSteps.forEach((stepId, stepIndex) => {
    const view = onboardingView({ kind: "step", stepId, stepIndex });
    assert.equal(view.kind, "step");
    assert.equal(view.stepIndex, stepIndex);
    assert.equal(view.stepCount, onboardingSteps.length);
    assert.equal(view.stepCount, 3);
    assert.equal(view.progress, (stepIndex + 1) / 3, "the three steps weigh the same");
    assert.ok(view.progress > 0 && view.progress <= 1);
    progresses.push(view.progress);
    assert.equal(view.title, onboardingUiLines.steps[stepId].title);
    assert.equal(view.body, onboardingUiLines.steps[stepId].body);
    assert.equal(view.secondaryLabel, onboardingUiLines.actions.skip);
    assert.equal(
      view.primaryLabel,
      stepIndex === onboardingSteps.length - 1 ? onboardingUiLines.actions.startFocus : onboardingUiLines.actions.next,
    );
    assert.deepEqual(Object.keys(view).sort(), stepKeys);
  });

  assert.deepEqual(progresses, [1 / 3, 2 / 3, 1]);

  const last = onboardingView({ kind: "step", stepId: "start_first_focus", stepIndex: 2 });
  assert.equal(last.primaryLabel, onboardingUiLines.actions.startFocus);
  assert.equal(last.progress, 1);
});

test("ask views use the registered questions with the accept and decline labels", () => {
  assert.deepEqual([...onboardingSteps].length, 3);
  assert.deepEqual([...onboardingAskPriority], ["telemetry", "autostart", "rating"]);
  for (const ask of onboardingAskPriority) {
    const view = onboardingView({ kind: "ask", ask });
    assert.equal(view.kind, "ask");
    assert.equal(view.ask, ask);
    assert.equal(view.question, onboardingUiLines.asks[ask]);
    assert.equal(view.acceptLabel, onboardingUiLines.actions.accept);
    assert.equal(view.declineLabel, onboardingUiLines.actions.decline);
    assert.deepEqual(Object.keys(view).sort(), askKeys);
  }
});

test("onboardingViewForState shows nothing before the first launch and mirrors every step", () => {
  assert.equal(chooseOnboardingPrompt(initialOnboardingState, {}), null);
  assert.equal(onboardingViewForState(initialOnboardingState, {}), null);

  let state = launched();
  for (let stepIndex = 0; stepIndex < onboardingSteps.length; stepIndex += 1) {
    const prompt = chooseOnboardingPrompt(state, {});
    assert.deepEqual(prompt, { kind: "step", stepId: onboardingSteps[stepIndex], stepIndex });
    assert.deepEqual(onboardingViewForState(state, {}), onboardingView(prompt));
    assert.equal(onboardingViewForState(state, {}).kind, "step");
    state = reduceOnboarding(state, { type: "advance" });
  }

  // The walkthrough is finished and only one launch happened, so no ask is eligible.
  assert.equal(state.stage, "completed");
  assert.equal(onboardingViewForState(state, {}), null);
});

test("onboardingViewForState returns the first eligible ask after completed or skipped onboarding", () => {
  const completed = terminal({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 });
  assert.deepEqual(chooseOnboardingPrompt(completed, {}), { kind: "ask", ask: "telemetry" });
  assert.deepEqual(onboardingViewForState(completed, {}), onboardingView({ kind: "ask", ask: "telemetry" }));

  const skipped = terminal({ stage: "skipped", launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 });
  assert.equal(skipped.stage, "skipped");
  assert.deepEqual(onboardingViewForState(skipped, {}), onboardingView({ kind: "ask", ask: "telemetry" }));

  // Ask gates not met: no walkthrough left and nothing to ask yet.
  assert.equal(onboardingViewForState(initialOnboardingState, { nowMs: 100 * DAY_MS }), null);
  assert.equal(onboardingViewForState(terminal(), {}), null);
  assert.equal(
    onboardingViewForState(terminal({ launches: 1, focusCompleted: 100, firstFocusCompletedAtMs: 0 }), {}),
    null,
  );
  assert.equal(onboardingViewForState(terminal({ launches: 2, focusCompleted: 0 }), {}), null);
});

test("ask priority and the one-ask-per-launch rule stay in sync with chooseOnboardingPrompt", () => {
  const first = 1000;
  const rich = terminal({ launches: 3, focusCompleted: 10, firstFocusCompletedAtMs: first });
  const now = first + 7 * DAY_MS;
  assert.deepEqual(chooseOnboardingPrompt(rich, { nowMs: now }), { kind: "ask", ask: "telemetry" });
  assert.deepEqual(onboardingViewForState(rich, { nowMs: now }), onboardingView({ kind: "ask", ask: "telemetry" }));

  const shown = reduceOnboarding(rich, { type: "ask_shown", ask: "telemetry" });
  assert.equal(shown.askShownAtLaunch, shown.launches);
  assert.equal(onboardingViewForState(shown, { nowMs: now }), null);

  let next = reduceOnboarding(shown, { type: "ask_response", ask: "telemetry", response: "declined" });
  assert.equal(onboardingViewForState(next, { nowMs: now }), null, "the same launch stays blocked");
  next = reduceOnboarding(next, { type: "launch" });
  assert.deepEqual(onboardingViewForState(next, { nowMs: now }), onboardingView({ kind: "ask", ask: "autostart" }));

  // A rating ask needs the caller-supplied clock; without it rating stays closed.
  const rated = reduceOnboarding(next, { type: "ask_response", ask: "autostart", response: "declined" });
  const ratingShown = reduceOnboarding(rated, { type: "launch" });
  assert.equal(onboardingViewForState(ratingShown, {}), null, "rating needs the caller-supplied clock");
  assert.deepEqual(
    onboardingViewForState(ratingShown, { nowMs: now }),
    onboardingView({ kind: "ask", ask: "rating" }),
  );
});

test("suppression and unknown contexts fail closed like chooseOnboardingPrompt", () => {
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
    assert.equal(onboardingViewForState(stepState, context), null, JSON.stringify(context));
    assert.equal(onboardingViewForState(askState, context), null, JSON.stringify(context));
  }

  // An omitted, null or non-object context cannot tell whether it is safe to prompt.
  assert.equal(onboardingViewForState(stepState), null);
  assert.equal(onboardingViewForState(stepState, null), null);
  assert.equal(onboardingViewForState(stepState, "idle"), null);

  const clear = {
    suppressed: false,
    hidden: false,
    unknown: false,
    focusRunning: false,
    reminderPending: false,
    silent_focus: false,
  };
  assert.deepEqual(
    onboardingViewForState(stepState, clear),
    onboardingView({ kind: "step", stepId: "meet_pet", stepIndex: 0 }),
  );
  assert.deepEqual(onboardingViewForState(askState, clear), onboardingView({ kind: "ask", ask: "telemetry" }));
});

test("views never mutate the prompt, the state or the registered content", () => {
  const prompt = deepFreeze({ kind: "step", stepId: "try_interaction", stepIndex: 1 });
  const promptBefore = JSON.stringify(prompt);
  onboardingView(prompt);
  assert.equal(JSON.stringify(prompt), promptBefore);

  const state = deepFreeze(terminal({ launches: 2, focusCompleted: 1, firstFocusCompletedAtMs: 100 }));
  const stateBefore = JSON.stringify(state);
  const askView = onboardingViewForState(state, {});
  assert.equal(JSON.stringify(state), stateBefore);
  assert.deepEqual(askView, onboardingView({ kind: "ask", ask: "telemetry" }));

  // Results are deterministic and always match their source table.
  assert.deepEqual(onboardingView(prompt), onboardingView(prompt));
  assert.equal(onboardingStepCopy("meet_pet").title, onboardingUiLines.steps.meet_pet.title);
});

test("the source stays pure: no host APIs, clock, storage or literal copy", async () => {
  const source = await readFile(new URL("../src/onboardingView.ts", import.meta.url), "utf8");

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
    "invoke(",
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "user-facing copy must stay outside this module");

  const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual([...new Set(imports)].sort(), ["./lines.ts", "./onboarding.ts"]);
});
