import test from "node:test";
import assert from "node:assert/strict";
import {
  INITIAL_AMBIENT_HISTORY,
  createInitialAmbientHistory,
  growthEventFromCompletion,
  normalizeAmbientHistory,
  normalizeGrowthState,
} from "../src/growthStore.ts";
import { GROWTH_SCHEMA_VERSION, INITIAL_ENERGY, STAGE_THRESHOLDS, createInitialGrowthState, stageForGrowth } from "../src/growth.ts";

test("the initial growth state survives a round trip through normalization", () => {
  const state = createInitialGrowthState();
  const normalized = normalizeGrowthState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(normalized, state);
});

test("a valid snapshot keeps its stage only when it matches the growth value", () => {
  const growth = STAGE_THRESHOLDS.leaf;
  const consistent = normalizeGrowthState({
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth,
    energy: 70,
    stage: stageForGrowth(growth),
    focusCompleted: 3,
    breakCompleted: 1,
    appliedEventIds: ["history:1:focus:600"],
  });
  assert.equal(consistent?.stage, "leaf");
  assert.equal(consistent?.growth, growth);
  assert.equal(consistent?.energy, 70);
  assert.deepEqual(consistent?.appliedEventIds, ["history:1:focus:600"]);

  const inconsistent = normalizeGrowthState({
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth,
    energy: 70,
    stage: "fruit",
    focusCompleted: 3,
    breakCompleted: 1,
    appliedEventIds: [],
  });
  // 阶段以成长值推导为准，读回的 stage 字段被纠正。
  assert.equal(inconsistent?.stage, "leaf");
});

test("broken snapshots are rejected instead of crashing the pet", () => {
  for (const value of [
    null,
    undefined,
    "nope",
    42,
    [],
    {},
    { schemaVersion: 9, growth: 1, energy: 10, focusCompleted: 1, breakCompleted: 0, appliedEventIds: [] },
    { schemaVersion: GROWTH_SCHEMA_VERSION, growth: -1, energy: 10, focusCompleted: 1, breakCompleted: 0, appliedEventIds: [] },
    { schemaVersion: GROWTH_SCHEMA_VERSION, growth: Number.NaN, energy: 10, focusCompleted: 1, breakCompleted: 0, appliedEventIds: [] },
    { schemaVersion: GROWTH_SCHEMA_VERSION, growth: 5, energy: 10, focusCompleted: 1, breakCompleted: 0 },
  ]) {
    assert.equal(normalizeGrowthState(value), null);
  }
});

test("a partially corrupt event id list is filtered instead of losing all progress", () => {
  const state = normalizeGrowthState({
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth: 5,
    energy: 10,
    focusCompleted: 1,
    breakCompleted: 0,
    appliedEventIds: [1, "history:1:focus:600", "", null],
  });
  assert.deepEqual(state?.appliedEventIds, ["history:1:focus:600"]);
  assert.equal(state?.growth, 5);
});

test("energy and counters are clamped into their valid ranges", () => {
  const low = normalizeGrowthState({
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth: 0,
    energy: -5,
    focusCompleted: 0,
    breakCompleted: 0,
    appliedEventIds: [],
  });
  assert.equal(low?.energy, 0);
  const high = normalizeGrowthState({
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth: 0,
    energy: 999,
    focusCompleted: 0,
    breakCompleted: 0,
    appliedEventIds: [],
  });
  assert.equal(high?.energy, 100);
  const fallback = normalizeGrowthState({
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth: 0,
    energy: INITIAL_ENERGY,
    focusCompleted: -3,
    breakCompleted: 2.5,
    appliedEventIds: [],
  });
  assert.equal(fallback, null, "negative or fractional counters are rejected");
});

test("completion records map to stable growth events", () => {
  assert.deepEqual(growthEventFromCompletion({ kind: "focus", elapsedSeconds: 1500, endedAt: 1767000000 }), {
    id: "history:1767000000:focus:1500",
    kind: "focus_completed",
    atMs: 1767000000000,
    completedSeconds: 1500,
  });
  for (const kind of ["short_break", "long_break", "break"]) {
    const event = growthEventFromCompletion({ kind, elapsedSeconds: 300, endedAt: 1767000001 });
    assert.equal(event?.kind, "break_completed");
  }
  // 同一个历史行无论观察多少次都得到同一个 id，保证幂等。
  assert.equal(
    growthEventFromCompletion({ kind: "focus", elapsedSeconds: 1500, endedAt: 1767000000 })?.id,
    growthEventFromCompletion({ kind: "focus", elapsedSeconds: 1500, endedAt: 1767000000 })?.id,
  );

  for (const record of [
    null,
    {},
    { kind: "focus" },
    { kind: "focus", elapsedSeconds: 0, endedAt: 1767000000 },
    { kind: "focus", elapsedSeconds: 1500, endedAt: 0 },
    { kind: "unknown", elapsedSeconds: 1500, endedAt: 1767000000 },
    { kind: "focus", elapsedSeconds: Number.NaN, endedAt: 1767000000 },
  ]) {
    assert.equal(growthEventFromCompletion(record), null);
  }
});

test("ambient history defaults are independent objects and normalize safely", () => {
  assert.deepEqual(normalizeAmbientHistory(INITIAL_AMBIENT_HISTORY), INITIAL_AMBIENT_HISTORY);
  const first = createInitialAmbientHistory();
  const second = createInitialAmbientHistory();
  assert.notEqual(first, second);
  first.seenReactionKeys.push("milestone_focus_1");
  assert.equal(second.seenReactionKeys.length, 0);

  const normalized = normalizeAmbientHistory({
    schemaVersion: 1,
    seenReactionKeys: ["a", 2, "", "b"],
    lastReactionAt: 123,
    lastFocusCompletedAt: -1,
  });
  assert.deepEqual(normalized?.seenReactionKeys, ["a", "b"]);
  assert.equal(normalized?.lastReactionAt, 123);
  assert.equal(normalized?.lastFocusCompletedAt, null);

  for (const value of [null, "x", [], { schemaVersion: 2 }, { schemaVersion: 1 }]) {
    assert.equal(normalizeAmbientHistory(value), null);
  }
});

test("the stored history keeps only the newest twenty reaction keys", () => {
  const keys = Array.from({ length: 30 }, (_, index) => `key-${index}`);
  const normalized = normalizeAmbientHistory({ schemaVersion: 1, seenReactionKeys: keys, lastReactionAt: null, lastFocusCompletedAt: null });
  assert.deepEqual(normalized?.seenReactionKeys, keys.slice(-20));
});
