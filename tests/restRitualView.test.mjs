import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  REST_RITUAL_STEPS,
  REST_RITUAL_TOTAL_SECONDS,
  currentRestRitualStep,
  finishRestRitual,
  restRitualElapsedSeconds,
  skipRestRitualStep,
  startRestRitual,
  tickRestRitual,
} from "../src/restRitual.ts";
import { restRitualLines } from "../src/lines.ts";
import { restRitualView } from "../src/restRitualView.ts";

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const actionLabels = {
  skipStep: restRitualLines.actions.skipStep,
  finishEarly: restRitualLines.actions.finishEarly,
  restart: restRitualLines.actions.restart,
  done: restRitualLines.actions.done,
};

function registeredStep(index) {
  const step = REST_RITUAL_STEPS[index];
  return { title: restRitualLines.steps[step.id].title, guidance: restRitualLines.steps[step.id].guidance };
}

function advanceTo(index) {
  const seconds = REST_RITUAL_STEPS.slice(0, index).reduce((total, step) => total + step.durationSeconds, 0);
  return tickRestRitual(startRestRitual(), seconds);
}

test("the opening view sits on the first step with no progress and registered copy", () => {
  const view = restRitualView(startRestRitual());

  assert.equal(view.title, restRitualLines.title);
  assert.equal(view.subtitle, restRitualLines.subtitle);
  assert.equal(view.disclaimer, restRitualLines.disclaimer);
  assert.equal(view.discomfort, restRitualLines.discomfort);
  assert.equal(view.stepDoneHint, restRitualLines.stepDone);

  assert.equal(view.status, "running");
  assert.equal(view.stepIndex, 0);
  assert.equal(view.stepCount, REST_RITUAL_STEPS.length);
  assert.equal(view.stepTitle, registeredStep(0).title);
  assert.equal(view.stepGuidance, registeredStep(0).guidance);
  assert.equal(view.elapsedSeconds, 0);
  assert.equal(view.totalSeconds, REST_RITUAL_TOTAL_SECONDS);
  assert.equal(view.progress, 0);
  assert.equal(view.outcomeTitle, null);
  assert.equal(view.outcomeMessage, null);
  assert.deepEqual(view.actions, actionLabels);
});

test("each step of the running ritual maps to that step and its elapsed time", () => {
  for (const [index, step] of REST_RITUAL_STEPS.entries()) {
    const state = advanceTo(index);
    const view = restRitualView(state);
    const secondsBefore = REST_RITUAL_STEPS.slice(0, index).reduce((total, item) => total + item.durationSeconds, 0);

    assert.equal(state.stepIndex, index);
    assert.equal(currentRestRitualStep(state).id, step.id);
    assert.equal(view.status, "running");
    assert.equal(view.stepIndex, index);
    assert.equal(view.stepCount, REST_RITUAL_STEPS.length);
    assert.equal(view.stepTitle, registeredStep(index).title);
    assert.equal(view.stepGuidance, registeredStep(index).guidance);
    assert.equal(view.elapsedSeconds, secondsBefore);
    assert.equal(view.elapsedSeconds, restRitualElapsedSeconds(state));
    assert.equal(view.totalSeconds, REST_RITUAL_TOTAL_SECONDS);
    assert.equal(view.progress, secondsBefore / REST_RITUAL_TOTAL_SECONDS);
    assert.equal(view.outcomeTitle, null);
    assert.equal(view.outcomeMessage, null);
  }
});

test("a tick that crosses the step boundary updates the index and title immediately", () => {
  const first = REST_RITUAL_STEPS[0];
  const view = restRitualView(tickRestRitual(startRestRitual(), first.durationSeconds + 3));

  assert.equal(view.status, "running");
  assert.equal(view.stepIndex, 1);
  assert.equal(view.stepTitle, registeredStep(1).title);
  assert.equal(view.stepGuidance, registeredStep(1).guidance);
  assert.equal(view.elapsedSeconds, first.durationSeconds + 3);
  assert.equal(view.progress, (first.durationSeconds + 3) / REST_RITUAL_TOTAL_SECONDS);
});

test("skipping a step advances right away and counts the skipped time as elapsed", () => {
  const partial = tickRestRitual(startRestRitual(), 5);
  const skipped = skipRestRitualStep(partial);
  const view = restRitualView(skipped);

  assert.equal(view.status, "running");
  assert.equal(view.stepIndex, 1);
  assert.equal(view.stepTitle, registeredStep(1).title);
  // The remaining 15 seconds of the first step are written off, so one full step counts.
  assert.equal(view.elapsedSeconds, REST_RITUAL_STEPS[0].durationSeconds);
  assert.equal(view.elapsedSeconds, restRitualElapsedSeconds(skipped));
  assert.equal(view.progress, 0.25);
  assert.equal(view.outcomeTitle, null);
  assert.equal(view.outcomeMessage, null);
});

test("skipping the last step completes with the registered completion copy", () => {
  let state = startRestRitual();
  for (const _step of REST_RITUAL_STEPS) state = skipRestRitualStep(state);

  assert.equal(state.status, "completed");
  assert.equal(currentRestRitualStep(state), null);

  const view = restRitualView(state);
  assert.equal(view.status, "completed");
  assert.equal(view.outcomeTitle, restRitualLines.completedTitle);
  assert.equal(view.outcomeMessage, restRitualLines.completedMessage);
  assert.equal(view.stepIndex, REST_RITUAL_STEPS.length - 1);
  assert.equal(view.stepCount, REST_RITUAL_STEPS.length);
  // The panel hides the step block after the ritual ends, but the view stays total.
  assert.equal(view.stepTitle, registeredStep(REST_RITUAL_STEPS.length - 1).title);
  assert.equal(view.elapsedSeconds, REST_RITUAL_TOTAL_SECONDS);
  assert.equal(view.progress, 1);
  assert.deepEqual(view.actions, actionLabels);
});

test("finishing early keeps the neutral ended copy and the restart and done actions", () => {
  const partial = tickRestRitual(startRestRitual(), 30);
  const ended = finishRestRitual(partial, "ended");
  const view = restRitualView(ended);

  assert.equal(view.status, "ended");
  assert.equal(view.outcomeTitle, restRitualLines.endedTitle);
  assert.equal(view.outcomeMessage, restRitualLines.endedMessage);
  assert.equal(currentRestRitualStep(ended), null);
  assert.equal(view.stepTitle, registeredStep(REST_RITUAL_STEPS.length - 1).title);
  assert.equal(view.elapsedSeconds, 30);
  assert.equal(view.elapsedSeconds, restRitualElapsedSeconds(ended));
  assert.equal(view.progress, 30 / REST_RITUAL_TOTAL_SECONDS);
  assert.deepEqual(view.actions, actionLabels);
  assert.deepEqual(Object.keys(view.actions).sort(), ["done", "finishEarly", "restart", "skipStep"]);
});

test("a completed outcome from an early finish reports full progress", () => {
  const partial = tickRestRitual(startRestRitual(), 30);
  const view = restRitualView(finishRestRitual(partial, "completed"));

  assert.equal(view.status, "completed");
  assert.equal(view.outcomeTitle, restRitualLines.completedTitle);
  assert.equal(view.outcomeMessage, restRitualLines.completedMessage);
  assert.equal(view.elapsedSeconds, REST_RITUAL_TOTAL_SECONDS);
  assert.equal(view.progress, 1);
  assert.deepEqual(view.actions, actionLabels);
});

test("elapsed overrun and corrupted totals are clamped inside the bar", () => {
  const initial = startRestRitual();
  const cases = [
    { state: { ...initial, totalRemainingSeconds: -30 }, elapsed: REST_RITUAL_TOTAL_SECONDS, progress: 1 },
    { state: { ...initial, totalRemainingSeconds: -REST_RITUAL_TOTAL_SECONDS - 25 }, elapsed: REST_RITUAL_TOTAL_SECONDS, progress: 1 },
    { state: { ...initial, totalRemainingSeconds: REST_RITUAL_TOTAL_SECONDS + 25 }, elapsed: 0, progress: 0 },
    { state: { ...initial, totalRemainingSeconds: Number.NaN }, elapsed: 0, progress: 0 },
    { state: { ...initial, stepIndex: -2 }, elapsed: 0, progress: 0, stepIndex: 0 },
    { state: { ...initial, stepIndex: REST_RITUAL_STEPS.length }, elapsed: 0, progress: 0, stepIndex: REST_RITUAL_STEPS.length - 1 },
  ];
  for (const entry of cases) {
    const view = restRitualView(entry.state);
    assert.equal(view.elapsedSeconds, entry.elapsed);
    assert.equal(view.totalSeconds, REST_RITUAL_TOTAL_SECONDS);
    assert.equal(view.progress, entry.progress);
    assert.ok(view.elapsedSeconds >= 0 && view.elapsedSeconds <= view.totalSeconds);
    assert.ok(view.progress >= 0 && view.progress <= 1);
    assert.ok(view.stepIndex >= 0 && view.stepIndex < view.stepCount);
    if (entry.stepIndex !== undefined) assert.equal(view.stepIndex, entry.stepIndex);
  }
});

test("progress never leaves 0..1, never moves backwards, and the last tick stops at the total", () => {
  let state = startRestRitual();
  let previous = restRitualView(state);
  assert.equal(previous.progress, 0);
  for (let second = 1; second <= REST_RITUAL_TOTAL_SECONDS + 5; second += 1) {
    state = tickRestRitual(state, 1);
    const next = restRitualView(state);
    assert.ok(next.progress >= previous.progress, "progress must not move backwards");
    assert.ok(next.progress >= 0 && next.progress <= 1, "progress must stay inside 0..1");
    assert.ok(next.elapsedSeconds <= next.totalSeconds, "elapsed must not pass the total");
    assert.ok(next.stepIndex >= 0 && next.stepIndex < next.stepCount);
    previous = next;
  }

  const last = restRitualView(tickRestRitual(startRestRitual(), REST_RITUAL_TOTAL_SECONDS + 60));
  assert.equal(last.status, "completed");
  assert.equal(last.elapsedSeconds, REST_RITUAL_TOTAL_SECONDS);
  assert.equal(last.progress, 1);
  assert.equal(last.outcomeTitle, restRitualLines.completedTitle);
});

test("busy copy is exactly the registered table for every status", () => {
  const states = [
    startRestRitual(),
    tickRestRitual(startRestRitual(), 45),
    skipRestRitualStep(startRestRitual()),
    tickRestRitual(startRestRitual(), REST_RITUAL_TOTAL_SECONDS),
    finishRestRitual(tickRestRitual(startRestRitual(), 12), "ended"),
  ];
  for (const state of states) {
    const view = restRitualView(state);
    assert.equal(view.title, restRitualLines.title);
    assert.equal(view.subtitle, restRitualLines.subtitle);
    assert.equal(view.disclaimer, restRitualLines.disclaimer);
    assert.equal(view.discomfort, restRitualLines.discomfort);
    assert.equal(view.stepDoneHint, restRitualLines.stepDone);
    assert.deepEqual(view.actions, actionLabels);
    for (const label of Object.values(view.actions)) assert.ok(label.length > 0);
  }
});

test("the view is pure, deterministic and never mutates or aliases its input", () => {
  const frozen = deepFreeze(tickRestRitual(startRestRitual(), 33));
  const snapshot = structuredClone(frozen);

  const first = restRitualView(frozen);
  const second = restRitualView(frozen);

  assert.deepEqual(first, second);
  assert.notEqual(first, second);
  assert.notEqual(first.actions, second.actions);
  assert.deepEqual(frozen, snapshot);
  assert.equal(restRitualView(frozen).progress, 33 / REST_RITUAL_TOTAL_SECONDS);
});

test("the view module has no clock, DOM, storage or Tauri access outside the ritual modules", async () => {
  const source = await readFile(new URL("../src/restRitualView.ts", import.meta.url), "utf8");
  const imports = [...new Set([...source.matchAll(/from\s+["']([^"']+)["']/g)].map(match => match[1]))];
  assert.deepEqual(imports.sort(), ["./lines.ts", "./restRitual.ts"]);
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "user-visible copy must come from src/lines.ts");
  for (const forbidden of [
    "Date",
    "Math.random",
    "setTimeout",
    "setInterval",
    "performance.now",
    "localStorage",
    "sessionStorage",
    "document.",
    "window.",
    "fetch(",
    "invoke",
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
});

test("the panel only renders view copy and keeps the modal keyboard contract", async () => {
  const source = await readFile(new URL("../src/RestRitualPanel.tsx", import.meta.url), "utf8");
  const imports = [...new Set([...source.matchAll(/from\s+["']([^"']+)["']/g)].map(match => match[1]))];
  assert.deepEqual(imports.sort(), ["./restRitualView.ts", "react"]);
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "user-visible copy must come from src/lines.ts");
  for (const required of [
    'role="dialog"',
    'aria-modal="true"',
    'role="progressbar"',
    'aria-valuenow',
    "onFinishEarly",
    "onDone",
    "stopPropagation",
    "useEffect",
    "primary.current?.focus()",
    "reducedMotion",
  ]) {
    assert.ok(source.includes(required), `missing ${required}`);
  }
  for (const forbidden of ["invoke", "setInterval", "setTimeout", "localStorage", "@tauri-apps/api"]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
});

test("the stylesheet carries the theme variables and a reduced-motion path", async () => {
  const source = await readFile(new URL("../src/restRitualPanel.css", import.meta.url), "utf8");
  for (const required of ["--accent", "--track", '[data-theme="dark"]', "is-reduced-motion", "is-completed", "rest-ritual-progress-fill", "@keyframes rest-ritual-in"]) {
    assert.ok(source.includes(required), `missing ${required}`);
  }
});
