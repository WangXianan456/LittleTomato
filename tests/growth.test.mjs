import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  BREAK_ENERGY_GAIN,
  FOCUS_ENERGY_COST_PER_MINUTE,
  GROWTH_EVENT_KINDS,
  GROWTH_PER_FOCUS_MINUTE,
  GROWTH_SCHEMA_VERSION,
  GROWTH_STAGES,
  INITIAL_ENERGY,
  INITIAL_GROWTH_STATE,
  MAX_CREDITED_FOCUS_SECONDS,
  MAX_ENERGY,
  MAX_GROWTH,
  MIN_ENERGY,
  STAGE_THRESHOLDS,
  applyGrowthEvent,
  createInitialGrowthState,
  growthFromEvents,
  isGrowthEvent,
  stageForGrowth,
} from "../src/growth.ts";

const MINUTE = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

function focus(id, atMs, completedSeconds = 25 * MINUTE) {
  return { id, kind: "focus_completed", atMs, completedSeconds };
}

function rest(id, atMs, completedSeconds = 5 * MINUTE) {
  return { id, kind: "break_completed", atMs, completedSeconds };
}

function focusCost(minutes) {
  return Math.ceil(minutes * FOCUS_ENERGY_COST_PER_MINUTE);
}

function stageIndex(stage) {
  return GROWTH_STAGES.indexOf(stage);
}

function compareEvents(a, b) {
  if (a.atMs !== b.atMs) return a.atMs < b.atMs ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  return a.completedSeconds < b.completedSeconds
    ? -1
    : a.completedSeconds > b.completedSeconds
      ? 1
      : 0;
}

test("initial state is empty, at sprout, and uses the exported initial energy", () => {
  const state = createInitialGrowthState();
  assert.deepEqual(state, {
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth: 0,
    energy: INITIAL_ENERGY,
    stage: "sprout",
    focusCompleted: 0,
    breakCompleted: 0,
    appliedEventIds: [],
  });
  assert.deepEqual(INITIAL_GROWTH_STATE, state);
  assert.equal(Object.isFrozen(INITIAL_GROWTH_STATE), true);
  assert.equal(Object.isFrozen(INITIAL_GROWTH_STATE.appliedEventIds), true);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
  assert.deepEqual(createInitialGrowthState(), state);
  assert.notEqual(createInitialGrowthState(), state);
  assert.notEqual(createInitialGrowthState().appliedEventIds, state.appliedEventIds);
  assert.deepEqual(Object.keys(state).sort(), [
    "appliedEventIds",
    "breakCompleted",
    "energy",
    "focusCompleted",
    "growth",
    "schemaVersion",
    "stage",
  ]);
  assert.deepEqual(growthFromEvents([]), state);
});

test("stage thresholds are ordered and exact boundary values select the higher stage", () => {
  assert.deepEqual([...GROWTH_STAGES], ["sprout", "leaf", "flower", "fruit"]);
  assert.deepEqual([...GROWTH_EVENT_KINDS], ["focus_completed", "break_completed"]);
  assert.equal(STAGE_THRESHOLDS.sprout, 0);
  for (let index = 1; index < GROWTH_STAGES.length; index += 1) {
    assert.ok(STAGE_THRESHOLDS[GROWTH_STAGES[index]] > STAGE_THRESHOLDS[GROWTH_STAGES[index - 1]]);
  }

  for (let index = 0; index < GROWTH_STAGES.length; index += 1) {
    const stage = GROWTH_STAGES[index];
    const threshold = STAGE_THRESHOLDS[stage];
    assert.equal(stageForGrowth(threshold), stage, `growth=${threshold}`);
    if (index > 0) {
      assert.equal(stageForGrowth(threshold - 1), GROWTH_STAGES[index - 1]);
      assert.equal(stageForGrowth(threshold - 0.01), GROWTH_STAGES[index - 1]);
    }
    if (index + 1 < GROWTH_STAGES.length) {
      assert.equal(stageForGrowth(threshold + 1), stage);
    }
  }

  assert.equal(stageForGrowth(-1), "sprout");
  assert.equal(stageForGrowth(Number.NaN), "sprout");
  assert.equal(stageForGrowth(Number.NEGATIVE_INFINITY), "sprout");
  assert.equal(stageForGrowth(Number.POSITIVE_INFINITY), "fruit");
  assert.equal(stageForGrowth(Number.MAX_SAFE_INTEGER), "fruit");
  assert.equal(stageForGrowth(STAGE_THRESHOLDS.fruit + 10_000), "fruit");
});

test("focus_completed adds whole-minute growth and spends a small amount of energy", () => {
  const initial = createInitialGrowthState();
  const after = applyGrowthEvent(initial, focus("f-1", 1000, 1500));

  assert.equal(after.growth, 25 * GROWTH_PER_FOCUS_MINUTE);
  assert.equal(after.energy, INITIAL_ENERGY - focusCost(25));
  assert.equal(after.stage, stageForGrowth(after.growth));
  assert.equal(after.focusCompleted, 1);
  assert.equal(after.breakCompleted, 0);
  assert.deepEqual(after.appliedEventIds, ["f-1"]);
  assert.ok(after.energy < INITIAL_ENERGY);
  assert.deepEqual(initial, createInitialGrowthState());
  assert.notEqual(after, initial);
});

test("break_completed restores energy without adding growth or changing stage", () => {
  const afterFocus = applyGrowthEvent(createInitialGrowthState(), focus("f-1", 1000));
  const afterBreak = applyGrowthEvent(afterFocus, rest("b-1", 2000, 300));

  assert.equal(afterBreak.growth, afterFocus.growth);
  assert.equal(afterBreak.stage, afterFocus.stage);
  assert.equal(afterBreak.energy, Math.min(MAX_ENERGY, afterFocus.energy + BREAK_ENERGY_GAIN));
  assert.equal(afterBreak.focusCompleted, afterFocus.focusCompleted);
  assert.equal(afterBreak.breakCompleted, 1);
  assert.deepEqual(afterBreak.appliedEventIds, ["b-1", "f-1"]);
  assert.ok(afterBreak.energy > afterFocus.energy);
});

test("energy stays within [MIN_ENERGY, MAX_ENERGY] and zero energy never blocks focus", () => {
  assert.equal(MIN_ENERGY, 0);
  assert.equal(MAX_ENERGY, 100);

  let state = createInitialGrowthState();
  let index = 0;
  while (state.energy > 0) {
    state = applyGrowthEvent(state, focus(`drain-${index}`, index, 1500));
    assert.ok(state.energy >= MIN_ENERGY, "energy never drops below its minimum");
    assert.ok(state.energy <= MAX_ENERGY, "energy never exceeds its cap");
    index += 1;
    assert.ok(index < 100, "energy should reach zero");
  }
  assert.equal(state.energy, 0);

  const atZero = state;
  state = applyGrowthEvent(state, focus("still-allowed", index, 1500));
  assert.equal(state.energy, 0);
  assert.equal(state.growth, atZero.growth + 25 * GROWTH_PER_FOCUS_MINUTE);
  assert.equal(state.focusCompleted, atZero.focusCompleted + 1);
  assert.equal(state.stage, stageForGrowth(state.growth));
  assert.ok(stageIndex(state.stage) >= stageIndex(atZero.stage), "stage never regresses");
  for (const banned of ["dead", "streak", "penalty"]) {
    assert.equal(banned in state, false);
  }

  const rested = applyGrowthEvent(state, rest("rest-from-zero", index + 1));
  assert.equal(rested.energy, Math.min(MAX_ENERGY, BREAK_ENERGY_GAIN));
  assert.equal(rested.growth, state.growth);
  assert.equal(rested.stage, state.stage);

  let filled = rested;
  let fills = 0;
  while (filled.energy < MAX_ENERGY) {
    filled = applyGrowthEvent(filled, rest(`fill-${fills}`, fills));
    assert.ok(filled.energy <= MAX_ENERGY);
    fills += 1;
    assert.ok(fills < 100, "energy should reach MAX_ENERGY");
  }
  assert.equal(filled.energy, MAX_ENERGY);

  const atCap = applyGrowthEvent(filled, rest("still-full", fills));
  assert.equal(atCap.energy, MAX_ENERGY);
  assert.equal(atCap.growth, filled.growth);
  assert.equal(atCap.stage, filled.stage);
});

test("time gaps do not decay anything and atMs only orders events", () => {
  const compact = growthFromEvents([
    focus("gap-a", 1000, 600),
    rest("gap-b", 2000, 300),
    focus("gap-c", 3000, 1200),
  ]);
  const spaced = growthFromEvents([
    focus("gap-a", 1000, 600),
    rest("gap-b", 1000 + 7 * DAY_MS, 300),
    focus("gap-c", 1000 + 365 * DAY_MS, 1200),
  ]);
  const shifted = growthFromEvents([
    focus("gap-a", 1000 + 13 * DAY_MS, 600),
    rest("gap-b", 2000 + 13 * DAY_MS, 300),
    focus("gap-c", 3000 + 13 * DAY_MS, 1200),
  ]);

  assert.deepEqual(spaced, compact);
  assert.deepEqual(shifted, compact);
  assert.ok(compact.growth > 0);
  assert.ok(compact.energy > 0);
});

test("skip and interrupt have no event, so nothing is subtracted", () => {
  const before = applyGrowthEvent(createInitialGrowthState(), focus("before-skip", 1000, 1500));
  const snapshot = JSON.stringify(before);

  const interrupted = { id: "interrupted", kind: "focus_completed", atMs: 2000, completedSeconds: 0 };
  assert.equal(isGrowthEvent(interrupted), false);
  assert.deepEqual(applyGrowthEvent(before, interrupted), before);
  assert.deepEqual(growthFromEvents([interrupted]), createInitialGrowthState());
  assert.equal(JSON.stringify(before), snapshot);
  assert.ok(before.growth > 0);

  // Unknown or legacy kinds are ignored too: there are no penalty event kinds.
  for (const kind of ["focus", "short_break", "long_break", "rest", "skip", "interrupt"]) {
    const event = { id: `unknown-${kind}`, kind, atMs: 1500, completedSeconds: 1500 };
    assert.equal(isGrowthEvent(event), false);
    assert.deepEqual(applyGrowthEvent(before, event), before);
  }
});

test("growthFromEvents replays by atMs and is independent of input order", () => {
  const events = [
    focus("r-3", 3000, 1200),
    rest("r-1", 1000, 300),
    focus("r-4", 4000, 1500),
    rest("r-2", 2000, 900),
    focus("r-5", 4000, 300),
  ];
  const sorted = [...events].sort(compareEvents);
  let sequential = createInitialGrowthState();
  for (const event of sorted) sequential = applyGrowthEvent(sequential, event);
  const expected = growthFromEvents(events);

  assert.deepEqual(expected, sequential);
  assert.deepEqual(expected.appliedEventIds, ["r-1", "r-2", "r-3", "r-4", "r-5"]);
  assert.deepEqual(growthFromEvents([...events].reverse()), expected);
  assert.deepEqual(growthFromEvents([events[2], events[0], events[4], events[1], events[3]]), expected);
  assert.deepEqual(JSON.parse(JSON.stringify(expected)), expected);
});

test("events sharing an atMs timestamp are tie-broken deterministically", () => {
  const tied = [
    focus("tie-b", 500, 120),
    rest("tie-a", 500, 300),
    focus("tie-c", 500, 60),
    focus("tie-d", 400, 60),
  ];
  const expectedOrder = [tied[3], tied[1], tied[0], tied[2]];
  let sequential = createInitialGrowthState();
  for (const event of expectedOrder) sequential = applyGrowthEvent(sequential, event);

  const fromForward = growthFromEvents(tied);
  assert.deepEqual(fromForward, sequential);
  assert.deepEqual(growthFromEvents([...tied].reverse()), fromForward);
  assert.deepEqual(growthFromEvents([tied[2], tied[0], tied[3], tied[1]]), fromForward);
});

test("duplicate event ids are idempotent and conflicting duplicates resolve deterministically", () => {
  const initial = createInitialGrowthState();
  const event = focus("dup-1", 100, 600);
  const once = applyGrowthEvent(initial, event);
  const twice = applyGrowthEvent(once, event);
  assert.deepEqual(twice, once);
  assert.notEqual(twice, once);
  assert.equal(twice.focusCompleted, 1);
  assert.deepEqual(growthFromEvents([event, event, event]), once);
  assert.equal(growthFromEvents([event, event, event]).focusCompleted, 1);

  const early = focus("conflict", 100, 60);
  const late = focus("conflict", 200, 600);
  const fromEarlyFirst = growthFromEvents([early, late]);
  const fromLateFirst = growthFromEvents([late, early]);
  assert.deepEqual(fromEarlyFirst, fromLateFirst);
  assert.deepEqual(fromEarlyFirst, growthFromEvents([early]));
  assert.equal(fromEarlyFirst.growth, GROWTH_PER_FOCUS_MINUTE);

  const tieFocus = focus("tie", 50, 60);
  const tieBreak = rest("tie", 50, 300);
  assert.deepEqual(growthFromEvents([tieFocus, tieBreak]), growthFromEvents([tieBreak, tieFocus]));

  const duplicatedBreak = rest("dup-break", 300, 300);
  const afterBreak = applyGrowthEvent(once, duplicatedBreak);
  assert.equal(applyGrowthEvent(afterBreak, duplicatedBreak).breakCompleted, 1);
});

test("invalid or malformed events are ignored without throwing or consuming their ids", () => {
  const initial = createInitialGrowthState();
  const invalidEvents = [
    null,
    undefined,
    42,
    "focus_completed",
    {},
    { kind: "focus_completed", atMs: 1, completedSeconds: 60 },
    { id: "", kind: "focus_completed", atMs: 1, completedSeconds: 60 },
    { id: "   ", kind: "break_completed", atMs: 1, completedSeconds: 60 },
    { id: "u-kind-1", kind: "focus", atMs: 1, completedSeconds: 60 },
    { id: "u-kind-2", kind: "short_break", atMs: 1, completedSeconds: 60 },
    { id: "u-kind-3", kind: "long_break", atMs: 1, completedSeconds: 60 },
    { id: "u-at-nan", kind: "focus_completed", atMs: Number.NaN, completedSeconds: 60 },
    { id: "u-at-inf", kind: "focus_completed", atMs: Number.POSITIVE_INFINITY, completedSeconds: 60 },
    { id: "u-at-neg-inf", kind: "focus_completed", atMs: Number.NEGATIVE_INFINITY, completedSeconds: 60 },
    { id: "u-seconds-nan", kind: "focus_completed", atMs: 1, completedSeconds: Number.NaN },
    { id: "u-seconds-inf", kind: "focus_completed", atMs: 1, completedSeconds: Number.POSITIVE_INFINITY },
    { id: "u-seconds-neg", kind: "focus_completed", atMs: 1, completedSeconds: -1 },
    { id: "u-seconds-zero", kind: "focus_completed", atMs: 1, completedSeconds: 0 },
    { id: "u-seconds-zero-break", kind: "break_completed", atMs: 1, completedSeconds: 0 },
    { id: "u-at-string", kind: "focus_completed", atMs: "1", completedSeconds: 60 },
    { id: "u-seconds-string", kind: "break_completed", atMs: 1, completedSeconds: "60" },
    { id: "u-missing-seconds", kind: "break_completed", atMs: 1 },
  ];

  for (const event of invalidEvents) {
    assert.equal(isGrowthEvent(event), false, JSON.stringify(event));
    const next = applyGrowthEvent(initial, event);
    assert.deepEqual(next, initial);
    assert.notEqual(next, initial);
  }
  assert.deepEqual(growthFromEvents(invalidEvents), initial);

  // An id that only appeared on an invalid event is not consumed.
  const valid = focus("u-seconds-nan", 2, 60);
  const after = applyGrowthEvent(initial, valid);
  assert.ok(after.growth > 0);
  assert.ok(after.appliedEventIds.includes("u-seconds-nan"));

  assert.deepEqual(growthFromEvents(null), initial);
  assert.deepEqual(growthFromEvents(undefined), initial);
  assert.deepEqual(growthFromEvents("not-an-array"), initial);
});

test("focus seconds are floored to whole minutes and extreme durations stay finite", () => {
  const initial = createInitialGrowthState();
  const oneMinute = applyGrowthEvent(initial, focus("one-minute", 1, 60));
  assert.equal(oneMinute.growth, GROWTH_PER_FOCUS_MINUTE);
  assert.equal(oneMinute.energy, INITIAL_ENERGY - focusCost(1));

  assert.equal(applyGrowthEvent(initial, focus("almost-two", 1, 119)).growth, GROWTH_PER_FOCUS_MINUTE);
  assert.equal(applyGrowthEvent(initial, focus("two", 1, 120)).growth, 2 * GROWTH_PER_FOCUS_MINUTE);
  assert.equal(applyGrowthEvent(initial, focus("fractional", 1, 60.9)).growth, GROWTH_PER_FOCUS_MINUTE);
  assert.equal(applyGrowthEvent(initial, focus("one-more-second", 1, 61)).growth, GROWTH_PER_FOCUS_MINUTE);

  const subMinute = focus("sub-minute", 1, 59);
  assert.equal(isGrowthEvent(subMinute), true);
  const afterSubMinute = applyGrowthEvent(initial, subMinute);
  assert.deepEqual(afterSubMinute, initial);
  assert.equal(afterSubMinute.appliedEventIds.includes("sub-minute"), false);

  const maxed = applyGrowthEvent(initial, focus("maxed", 1, MAX_CREDITED_FOCUS_SECONDS));
  const maxMinutes = Math.floor(MAX_CREDITED_FOCUS_SECONDS / MINUTE);
  const maxGrowth = maxMinutes * GROWTH_PER_FOCUS_MINUTE;
  assert.equal(maxed.growth, maxGrowth);
  assert.equal(maxed.energy, INITIAL_ENERGY - focusCost(maxMinutes));
  assert.equal(Number.isFinite(maxed.growth), true);
  assert.equal(Number.isSafeInteger(maxed.growth), true);
  assert.equal(maxed.stage, stageForGrowth(maxed.growth));

  for (const seconds of [MAX_CREDITED_FOCUS_SECONDS + 1, 1e15, Number.MAX_SAFE_INTEGER, Number.MAX_VALUE]) {
    const huge = applyGrowthEvent(initial, focus(`huge-${seconds}`, 1, seconds));
    assert.equal(huge.growth, maxGrowth, String(seconds));
    assert.equal(huge.energy, maxed.energy, String(seconds));
    assert.equal(Number.isFinite(huge.growth), true);
    assert.equal(Number.isSafeInteger(huge.growth), true);
    assert.equal(huge.stage, maxed.stage);
    assert.equal(Number.isFinite(huge.energy), true);
  }

  const nearCap = { ...initial, growth: MAX_GROWTH - 1, stage: "fruit" };
  const capped = applyGrowthEvent(nearCap, focus("near-cap", 1, 60));
  assert.equal(capped.growth, MAX_GROWTH);
  assert.equal(Number.isSafeInteger(capped.growth), true);
  assert.equal(capped.stage, "fruit");
  const cappedAgain = applyGrowthEvent(capped, focus("near-cap-2", 2, 60));
  assert.equal(cappedAgain.growth, MAX_GROWTH);
  assert.equal(Number.isFinite(cappedAgain.growth), true);
});

test("the pure API returns new objects and never mutates its inputs", () => {
  const initial = createInitialGrowthState();
  const initialSnapshot = JSON.stringify(initial);
  const event = focus("imm-1", 1, 600);
  const eventSnapshot = JSON.stringify(event);
  const after = applyGrowthEvent(initial, event);

  assert.notEqual(after, initial);
  assert.notEqual(after.appliedEventIds, initial.appliedEventIds);
  assert.equal(JSON.stringify(initial), initialSnapshot);
  assert.equal(JSON.stringify(event), eventSnapshot);
  assert.deepEqual(initial.appliedEventIds, []);
  assert.deepEqual(after.appliedEventIds, ["imm-1"]);

  const list = [focus("i-3", 3, 60), focus("i-1", 1, 60), focus("i-2", 2, 60)];
  const listSnapshot = JSON.stringify(list);
  const replayed = growthFromEvents(list);
  assert.equal(JSON.stringify(list), listSnapshot);
  assert.notEqual(growthFromEvents(list), replayed);
  assert.notEqual(growthFromEvents(list).appliedEventIds, replayed.appliedEventIds);

  const frozenState = Object.freeze({
    ...initial,
    appliedEventIds: Object.freeze([...initial.appliedEventIds]),
  });
  const frozenEvent = Object.freeze({ ...event });
  const frozenAfter = applyGrowthEvent(frozenState, frozenEvent);
  assert.equal(frozenAfter.growth, after.growth);
  assert.equal(frozenAfter.energy, after.energy);
  assert.deepEqual(frozenState, initial);
});

test("stage transitions happen exactly at thresholds while one-minute focus continues at zero energy", () => {
  const lastStage = GROWTH_STAGES[GROWTH_STAGES.length - 1];
  const steps = STAGE_THRESHOLDS[lastStage] / GROWTH_PER_FOCUS_MINUTE;
  assert.ok(Number.isInteger(steps));

  let state = createInitialGrowthState();
  let previousStage = state.stage;
  for (let step = 1; step <= steps; step += 1) {
    state = applyGrowthEvent(state, focus(`step-${step}`, step, 60));
    assert.equal(state.growth, step * GROWTH_PER_FOCUS_MINUTE);
    assert.equal(state.stage, stageForGrowth(state.growth));
    assert.ok(stageIndex(state.stage) >= stageIndex(previousStage));
    if (Object.values(STAGE_THRESHOLDS).includes(state.growth)) {
      const owner = GROWTH_STAGES.find((stage) => STAGE_THRESHOLDS[stage] === state.growth);
      assert.equal(state.stage, owner);
    }
    previousStage = state.stage;
  }

  assert.equal(state.stage, lastStage);
  assert.equal(state.energy, 0, "one-minute focus continues after energy reaches zero");
  assert.equal(state.focusCompleted, steps);
});

test("a deterministic mixed sequence preserves every invariant and replays identically when shuffled", () => {
  let seed = 0x9e3779b9;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const events = [];
  for (let index = 0; index < 160; index += 1) {
    const kind = GROWTH_EVENT_KINDS[Math.floor(random() * GROWTH_EVENT_KINDS.length)];
    const seconds =
      random() < 0.05
        ? -1 - Math.floor(random() * 1000)
        : 1 + Math.floor(random() * (MAX_CREDITED_FOCUS_SECONDS + 600));
    const atMs = Math.floor(random() * 1_000_000);
    const reuse = random() < 0.15 && events.length > 0;
    const id = reuse ? events[Math.floor(random() * events.length)].id : `mix-${index}`;
    events.push({ id, kind, atMs, completedSeconds: seconds });
  }

  const sorted = [...events].sort(compareEvents);
  let state = createInitialGrowthState();
  for (const event of sorted) {
    const previous = state;
    state = applyGrowthEvent(state, event);

    assert.ok(state.growth >= previous.growth);
    assert.ok(stageIndex(state.stage) >= stageIndex(previous.stage));
    assert.equal(state.stage, stageForGrowth(state.growth));
    assert.ok(Number.isFinite(state.growth));
    assert.ok(Number.isFinite(state.energy));
    assert.ok(state.energy >= MIN_ENERGY && state.energy <= MAX_ENERGY);
    assert.ok(state.focusCompleted >= previous.focusCompleted);
    assert.ok(state.breakCompleted >= previous.breakCompleted);
    assert.equal(new Set(state.appliedEventIds).size, state.appliedEventIds.length);
    assert.deepEqual(state.appliedEventIds, [...state.appliedEventIds].sort());
    assert.equal(state.focusCompleted + state.breakCompleted, state.appliedEventIds.length);
    assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
  }

  assert.ok(state.appliedEventIds.length > 0);
  assert.deepEqual(growthFromEvents(events), state);
  assert.deepEqual(growthFromEvents([...events].reverse()), state);

  const shuffled = [...events];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapWith = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapWith]] = [shuffled[swapWith], shuffled[index]];
  }
  assert.deepEqual(growthFromEvents(shuffled), state);
});

test("the growth module stays dependency-free, clock-free, and has no user-visible copy", () => {
  const source = readFileSync(new URL("../src/growth.ts", import.meta.url), "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  assert.equal(/\bimport\b/.test(code), false);
  assert.equal(/\brequire\s*\(/.test(code), false);
  for (const banned of [
    "Date",
    "performance",
    "setTimeout",
    "setInterval",
    "setImmediate",
    "Math.random",
    "window",
    "document",
    "localStorage",
    "sessionStorage",
    "navigator",
    "fetch",
  ]) {
    assert.equal(code.includes(banned), false, `${banned} is not allowed in the growth kernel`);
  }
  assert.equal(/[\u4e00-\u9fff]/.test(code), false);
});
