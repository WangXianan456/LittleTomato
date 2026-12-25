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

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test("the ritual has four fixed, registered steps and lasts 60 to 120 seconds", () => {
  assert.equal(REST_RITUAL_STEPS.length, 4);
  assert.deepEqual(REST_RITUAL_STEPS.map(step => step.id), ["lookAway", "breathe", "stretch", "water"]);
  for (const step of REST_RITUAL_STEPS) {
    assert.ok(Number.isInteger(step.durationSeconds), `${step.id} duration must be an integer`);
    assert.ok(step.durationSeconds > 0, `${step.id} duration must be positive`);
    assert.equal(step.title, restRitualLines.steps[step.id].title);
    assert.equal(step.guidance, restRitualLines.steps[step.id].guidance);
    assert.ok(step.title.length > 0 && step.guidance.length > 0);
  }
  const lookAway = REST_RITUAL_STEPS.find(step => step.id === "lookAway");
  assert.ok(lookAway && lookAway.durationSeconds >= 20);
  assert.ok(REST_RITUAL_TOTAL_SECONDS >= 60 && REST_RITUAL_TOTAL_SECONDS <= 120);
  assert.equal(
    REST_RITUAL_TOTAL_SECONDS,
    REST_RITUAL_STEPS.reduce((total, step) => total + step.durationSeconds, 0),
  );
});

test("startRestRitual begins a fresh running ritual at the first step", () => {
  const state = startRestRitual();
  assert.deepEqual(state, {
    status: "running",
    stepIndex: 0,
    stepRemainingSeconds: REST_RITUAL_STEPS[0].durationSeconds,
    totalRemainingSeconds: REST_RITUAL_TOTAL_SECONDS,
    skippedStepIds: [],
  });
  assert.equal(currentRestRitualStep(state).id, "lookAway");
  assert.equal(restRitualElapsedSeconds(state), 0);
});

test("tick advances whole seconds and carries into the next step at the exact boundary", () => {
  const first = REST_RITUAL_STEPS[0];
  let state = tickRestRitual(startRestRitual(), 1);
  assert.equal(state.stepIndex, 0);
  assert.equal(state.stepRemainingSeconds, first.durationSeconds - 1);
  assert.equal(state.totalRemainingSeconds, REST_RITUAL_TOTAL_SECONDS - 1);

  state = tickRestRitual(state, first.durationSeconds - 1);
  assert.equal(state.stepIndex, 1);
  assert.equal(state.stepRemainingSeconds, REST_RITUAL_STEPS[1].durationSeconds);
  assert.equal(state.totalRemainingSeconds, REST_RITUAL_TOTAL_SECONDS - first.durationSeconds);
  assert.equal(currentRestRitualStep(state).id, "breathe");

  state = tickRestRitual(state, 1);
  assert.equal(state.stepIndex, 1);
  assert.equal(state.stepRemainingSeconds, REST_RITUAL_STEPS[1].durationSeconds - 1);

  const exact = tickRestRitual(startRestRitual(), first.durationSeconds);
  assert.equal(exact.stepIndex, 1);
  assert.equal(exact.stepRemainingSeconds, REST_RITUAL_STEPS[1].durationSeconds);
  assert.equal(exact.totalRemainingSeconds, REST_RITUAL_TOTAL_SECONDS - first.durationSeconds);
});

test("a larger tick can cross several steps and stop inside the right one", () => {
  const delta = REST_RITUAL_STEPS[0].durationSeconds + REST_RITUAL_STEPS[1].durationSeconds + 5;
  const state = tickRestRitual(startRestRitual(), delta);
  assert.equal(state.stepIndex, 2);
  assert.equal(state.stepRemainingSeconds, REST_RITUAL_STEPS[2].durationSeconds - 5);
  assert.equal(state.totalRemainingSeconds, REST_RITUAL_TOTAL_SECONDS - delta);
  assert.equal(restRitualElapsedSeconds(state), delta);

  const toLast = tickRestRitual(state, state.stepRemainingSeconds);
  assert.equal(toLast.stepIndex, 3);
  assert.equal(toLast.stepRemainingSeconds, REST_RITUAL_STEPS[3].durationSeconds);
  assert.equal(toLast.totalRemainingSeconds, REST_RITUAL_STEPS[3].durationSeconds);
});

test("reaching exactly the total duration completes the ritual and later ticks cannot change it", () => {
  const almost = tickRestRitual(startRestRitual(), REST_RITUAL_TOTAL_SECONDS - 1);
  assert.equal(almost.status, "running");
  assert.equal(almost.stepIndex, REST_RITUAL_STEPS.length - 1);
  assert.equal(almost.stepRemainingSeconds, 1);
  assert.equal(almost.totalRemainingSeconds, 1);
  assert.equal(tickRestRitual(almost, 1).status, "completed");

  const exact = tickRestRitual(startRestRitual(), REST_RITUAL_TOTAL_SECONDS);
  assert.deepEqual(exact, {
    status: "completed",
    stepIndex: REST_RITUAL_STEPS.length,
    stepRemainingSeconds: 0,
    totalRemainingSeconds: 0,
    skippedStepIds: [],
  });
  assert.equal(currentRestRitualStep(exact), null);
  assert.equal(restRitualElapsedSeconds(exact), REST_RITUAL_TOTAL_SECONDS);
  assert.deepEqual(tickRestRitual(startRestRitual(), REST_RITUAL_TOTAL_SECONDS + 1), exact);
  assert.deepEqual(tickRestRitual(startRestRitual(), Number.MAX_SAFE_INTEGER), exact);
  assert.equal(tickRestRitual(exact, 1), exact);
});

test("zero and invalid tick amounts are ignored without throwing", () => {
  const state = tickRestRitual(startRestRitual(), 7);
  for (const delta of [0, -1, -99, NaN, Infinity, -Infinity, 0.5]) {
    assert.equal(tickRestRitual(state, delta), state, `tick ${delta} must be a no-op`);
  }
  // Fractions are floored to whole seconds: 1.9 advances one second.
  assert.equal(tickRestRitual(state, 1.9).stepRemainingSeconds, state.stepRemainingSeconds - 1);
  assert.equal(state.totalRemainingSeconds, REST_RITUAL_TOTAL_SECONDS - 7);
});

test("skipping advances immediately, records the skip, and the last skip is a normal completion", () => {
  let state = tickRestRitual(startRestRitual(), 5);
  state = skipRestRitualStep(state);
  assert.equal(state.status, "running");
  assert.equal(state.stepIndex, 1);
  assert.equal(state.stepRemainingSeconds, REST_RITUAL_STEPS[1].durationSeconds);
  assert.equal(state.totalRemainingSeconds, REST_RITUAL_TOTAL_SECONDS - REST_RITUAL_STEPS[0].durationSeconds);
  assert.deepEqual(state.skippedStepIds, ["lookAway"]);

  state = skipRestRitualStep(state);
  state = skipRestRitualStep(state);
  assert.equal(state.stepIndex, 3);
  assert.deepEqual(state.skippedStepIds, ["lookAway", "breathe", "stretch"]);
  assert.equal(state.totalRemainingSeconds, REST_RITUAL_STEPS[3].durationSeconds);

  const done = skipRestRitualStep(state);
  assert.equal(done.status, "completed");
  assert.equal(done.stepIndex, REST_RITUAL_STEPS.length);
  assert.equal(done.stepRemainingSeconds, 0);
  assert.equal(done.totalRemainingSeconds, 0);
  assert.deepEqual(done.skippedStepIds, ["lookAway", "breathe", "stretch", "water"]);
  assert.equal(skipRestRitualStep(done), done);
  assert.equal(tickRestRitual(done, 1), done);
});

test("skipping every step in order reaches a normal completed state", () => {
  let state = startRestRitual();
  for (const step of REST_RITUAL_STEPS) {
    assert.equal(currentRestRitualStep(state).id, step.id);
    state = skipRestRitualStep(state);
  }
  assert.equal(state.status, "completed");
  assert.equal(currentRestRitualStep(state), null);
});

test("finishing early is a neutral ended outcome and never punishes or fails", () => {
  const before = deepFreeze(tickRestRitual(startRestRitual(), 25));
  const snapshot = structuredClone(before);
  const ended = finishRestRitual(before, "ended");
  assert.equal(ended.status, "ended");
  assert.ok(!["failed", "error"].includes(ended.status));
  assert.equal(ended.stepIndex, before.stepIndex);
  assert.equal(ended.stepRemainingSeconds, before.stepRemainingSeconds);
  assert.equal(ended.totalRemainingSeconds, before.totalRemainingSeconds);
  assert.deepEqual(ended.skippedStepIds, before.skippedStepIds);
  assert.equal(currentRestRitualStep(ended), null);
  assert.equal(tickRestRitual(ended, 5), ended);
  assert.equal(skipRestRitualStep(ended), ended);
  assert.equal(finishRestRitual(ended), ended);
  assert.deepEqual(before, snapshot);
  assert.equal(finishRestRitual(startRestRitual()).status, "ended");

  const completed = finishRestRitual(startRestRitual(), "completed");
  assert.equal(completed.status, "completed");
  assert.equal(completed.totalRemainingSeconds, 0);
  assert.equal(finishRestRitual(completed, "ended"), completed);
});

test("startRestRitual restarts cleanly after partial, skipped, ended or completed runs", () => {
  const initial = startRestRitual();
  const partial = tickRestRitual(initial, 30);
  const skipped = skipRestRitualStep(partial);
  const ended = finishRestRitual(partial, "ended");
  const completed = tickRestRitual(initial, REST_RITUAL_TOTAL_SECONDS);
  for (const previous of [partial, skipped, ended, completed]) {
    const restarted = startRestRitual();
    assert.deepEqual(restarted, initial);
    assert.notEqual(restarted, previous);
  }
});

test("transitions are pure, deterministic and never mutate their input", () => {
  const initial = deepFreeze(startRestRitual());
  const initialSnapshot = structuredClone(initial);
  const tickA = tickRestRitual(initial, 45);
  const tickB = tickRestRitual(initial, 45);
  assert.deepEqual(tickA, tickB);
  assert.notEqual(tickA, initial);
  assert.deepEqual(initial, initialSnapshot);

  const frozen = deepFreeze(structuredClone(tickA));
  const frozenSnapshot = structuredClone(frozen);
  const skipA = skipRestRitualStep(frozen);
  const skipB = skipRestRitualStep(frozen);
  assert.deepEqual(skipA, skipB);
  assert.notEqual(skipA, frozen);
  assert.notEqual(skipA.skippedStepIds, frozen.skippedStepIds);
  assert.deepEqual(frozen, frozenSnapshot);

  const skippedSnapshot = structuredClone(skipA);
  const ended = finishRestRitual(frozen, "ended");
  assert.equal(ended.status, "ended");
  assert.deepEqual(frozen, frozenSnapshot);
  assert.deepEqual(skipA, skippedSnapshot);
});

test("the module keeps user-facing copy out and has no clock, DOM, storage or unrelated imports", async () => {
  const source = await readFile(new URL("../src/restRitual.ts", import.meta.url), "utf8");
  const imports = [...source.matchAll(/from\s+["']([^"']+)["']/g)].map(match => match[1]);
  assert.deepEqual(imports, ["./lines.ts"]);
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "user-visible copy must live in src/lines.ts");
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
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
});
