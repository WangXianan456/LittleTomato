import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GROWTH_SCHEMA_VERSION, STAGE_THRESHOLDS, applyGrowthEvent, createInitialGrowthState, stageForGrowth } from "../src/growth.ts";
import { celebrationForFirstFocus, celebrationForStageUp } from "../src/celebrationMoments.ts";
import {
  APPLIED_EVENT_ID_LIMIT,
  createInitialAmbientHistory,
  growthEventFromCompletion,
  trimAppliedEventIds,
} from "../src/growthStore.ts";
import { growthFromRecords } from "../src/growthSync.ts";

const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;
const RESULT_KEYS = ["ambient", "applied", "lastFocusAtMs", "moment", "state"];

/** A valid growth snapshot; only the fields growthSync reads are called out. */
function stateWith({ growth = 0, energy = 60, focusCompleted = 0, breakCompleted = 0, appliedEventIds = [], stage } = {}) {
  return {
    ...createInitialGrowthState(),
    growth,
    energy,
    focusCompleted,
    breakCompleted,
    stage: stage ?? stageForGrowth(growth),
    appliedEventIds,
  };
}

function ambientWith({ seenReactionKeys = [], lastReactionAt = null, lastFocusCompletedAt = null } = {}) {
  return { schemaVersion: 1, seenReactionKeys, lastReactionAt, lastFocusCompletedAt };
}

function record(kind, elapsedSeconds, endedAt) {
  return { kind, elapsedSeconds, endedAt };
}

const focus = (minutes, endedAt) => record("focus", minutes * 60, endedAt);
const shortBreak = (endedAt, seconds = 300) => record("short_break", seconds, endedAt);

/** Same id format as growthEventFromCompletion, so tests can pre-apply a record. */
function idOf(value) {
  const event = growthEventFromCompletion(value);
  assert.ok(event, `expected ${JSON.stringify(value)} to map to a growth event`);
  return event.id;
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function snapshot(value) {
  return JSON.parse(JSON.stringify(value));
}

function sourceWithoutComments(file) {
  return readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

/** Assert the documented shape of a result, with no extra fields. */
function assertResultShape(result) {
  assert.ok(result && typeof result === "object");
  assert.deepEqual(Object.keys(result).sort(), [...RESULT_KEYS].sort());
}

function assertNoCelebration(result) {
  assert.equal(result.applied, false);
  assert.equal(result.lastFocusAtMs, null);
  assert.equal(result.moment, null);
}

function sync(current, ambient, records) {
  return growthFromRecords({ current, ambient, records });
}

test("empty records is a no-op that keeps the given state and ambient", () => {
  const current = deepFreeze(stateWith({ growth: 90, energy: 55, focusCompleted: 4, breakCompleted: 2, appliedEventIds: ["history:1:focus:1500"] }));
  const ambient = deepFreeze(ambientWith({ seenReactionKeys: ["milestone_focus_1"], lastReactionAt: 7, lastFocusCompletedAt: 1000 }));

  const result = sync(current, ambient, []);
  assertResultShape(result);
  assertNoCelebration(result);
  assert.equal(result.state, current, "the untouched snapshot is returned as-is, not re-copied");
  assert.equal(result.ambient, ambient);
  assert.deepEqual(snapshot(result.state), snapshot(current));
});

test("all records already applied are skipped: applied=false and no history celebration", () => {
  const older = [focus(25, 100), shortBreak(150)];
  const current = deepFreeze(stateWith({ growth: 30, energy: 67, focusCompleted: 2, breakCompleted: 1, appliedEventIds: older.map(idOf) }));
  const ambient = deepFreeze(ambientWith({ seenReactionKeys: ["milestone_focus_2"], lastReactionAt: 777, lastFocusCompletedAt: older[0].endedAt * 1000 }));

  const result = sync(current, ambient, deepFreeze(older.map(item => ({ ...item }))));
  assertResultShape(result);
  assertNoCelebration(result);
  assert.equal(result.state, current);
  assert.equal(result.ambient, ambient);
  // Re-observing the record that once crossed into leaf must not fire a stage-up again.
  assert.equal(result.state.stage, "leaf");
  assert.equal(result.moment, null);
});

test("a single new focus updates growth, counters, ambient lastFocusCompletedAt and reports the first focus", () => {
  const incoming = focus(25, 1000);
  const current = deepFreeze(createInitialGrowthState());
  const ambient = deepFreeze(ambientWith({ seenReactionKeys: ["milestone_focus_1"], lastReactionAt: 4242, lastFocusCompletedAt: null }));

  const result = sync(current, ambient, deepFreeze([{ ...incoming }]));
  assertResultShape(result);
  assert.equal(result.applied, true);
  assert.equal(result.lastFocusAtMs, incoming.endedAt * 1000);
  assert.equal(result.state.growth, 25);
  assert.equal(result.state.focusCompleted, 1);
  assert.equal(result.state.breakCompleted, 0);
  assert.equal(result.state.energy, 55, "25 focused minutes cost ceil(25 * 0.2) = 5 energy");
  assert.equal(result.state.stage, "sprout");
  assert.deepEqual(result.state.appliedEventIds, [idOf(incoming)]);

  // Only lastFocusCompletedAt moves; the rest of the ambient history is preserved verbatim.
  assert.deepEqual(result.ambient, {
    schemaVersion: 1,
    seenReactionKeys: ["milestone_focus_1"],
    lastReactionAt: 4242,
    lastFocusCompletedAt: incoming.endedAt * 1000,
  });
  assert.notEqual(result.ambient, ambient);

  assert.ok(result.moment);
  assert.equal(result.moment.kind, "first_focus");
  assert.equal(result.moment.stage, "sprout");
  assert.deepEqual(snapshot(result.moment), snapshot(celebrationForFirstFocus(current, result.state)));
});

test("mixed old/new records are applied in record order and produce exactly one moment", () => {
  const skipped = shortBreak(50);
  const current = stateWith({ growth: 0, energy: 72, focusCompleted: 0, breakCompleted: 1, appliedEventIds: [idOf(skipped)] });
  const ambient = ambientWith({ seenReactionKeys: ["k1"], lastReactionAt: 900 });

  // old → new → old-less → new: only the records without a stored id change the state.
  const records = [skipped, focus(25, 100), shortBreak(60), focus(60, 200)];
  const result = sync(current, ambient, records);

  assertResultShape(result);
  assert.equal(result.applied, true);
  assert.equal(result.state.growth, 25 + 60, "25 + 60 credited minutes");
  assert.equal(result.state.focusCompleted, 2);
  assert.equal(result.state.breakCompleted, 1 + 1, "the skipped break is not counted twice");
  // 72 - 5 (focus 25m) + 12 (break) - 12 (focus 60m) = 67
  assert.equal(result.state.energy, 67);
  assert.equal(result.state.stage, "leaf");
  assert.deepEqual([...result.state.appliedEventIds].sort(), [skipped, focus(25, 100), shortBreak(60), focus(60, 200)].map(idOf).sort());
  assert.equal(result.lastFocusAtMs, 200 * 1000, "last applied focus in record order");
  assert.equal(result.ambient.lastFocusCompletedAt, 200 * 1000);
  assert.equal(result.ambient.lastReactionAt, 900);
  assert.deepEqual(result.ambient.seenReactionKeys, ["k1"]);

  // The first focus is the first (and only) celebration of this sync; the later
  // stage up (25 -> 85 → leaf) must not replace it: at most one moment per sync.
  assert.equal(result.moment.kind, "first_focus");
  assert.equal(result.moment.stage, "sprout");
});

test("one completion that crosses a stage threshold celebrates once with the highest stage reached", () => {
  const boundary = STAGE_THRESHOLDS.leaf - 1;
  const current = stateWith({ growth: boundary, focusCompleted: 2 });
  const crossing = focus(1, 100);
  const result = sync(current, ambientWith(), [crossing]);

  assert.equal(result.applied, true);
  assert.equal(result.state.growth, STAGE_THRESHOLDS.leaf);
  assert.equal(result.state.stage, "leaf");
  assert.equal(result.moment.kind, "stage_up");
  assert.equal(result.moment.stage, "leaf");
  assert.deepEqual(snapshot(result.moment), snapshot(celebrationForStageUp(current, result.state)));

  // A single long focus can cross two thresholds at once: only the highest is announced.
  const jump = sync(createInitialGrowthState(), ambientWith(), [focus(150, 300)]);
  assert.equal(jump.state.growth, 150, "150 focused minutes are credited in one event");
  assert.equal(jump.state.stage, "flower");
  assert.equal(jump.moment.kind, "stage_up");
  assert.equal(jump.moment.stage, "flower");
});

test("when one completion is both a stage up and the first focus, the stage up wins", () => {
  const current = stateWith({ growth: STAGE_THRESHOLDS.leaf - 1, focusCompleted: 0 });
  const result = sync(current, ambientWith(), [focus(25, 100)]);

  assert.equal(result.state.growth, STAGE_THRESHOLDS.leaf + 24);
  assert.equal(result.state.focusCompleted, 1);
  assert.equal(result.moment.kind, "stage_up", "the bigger milestone wins; still only one moment");
  assert.equal(result.moment.stage, "leaf");
});

test("corrupt records mixed into the batch are ignored instead of throwing", () => {
  const valid = focus(25, 1700000300);
  const records = [
    null,
    {},
    "not a record",
    42,
    [],
    { kind: "focus" },
    { kind: "focus", elapsedSeconds: 0, endedAt: 1700000100 },
    { kind: "focus", elapsedSeconds: 1500, endedAt: 0 },
    { kind: "surprise", elapsedSeconds: 1500, endedAt: 1700000200 },
    { kind: "focus", elapsedSeconds: Number.NaN, endedAt: 1700000250 },
    valid,
  ];

  let result;
  assert.doesNotThrow(() => { result = sync(createInitialGrowthState(), ambientWith(), records); });
  assert.equal(result.applied, true, "the one valid record still counts");
  assert.equal(result.state.focusCompleted, 1);
  assert.equal(result.state.growth, 25);
  assert.equal(result.lastFocusAtMs, valid.endedAt * 1000);
  assert.equal(result.moment.kind, "first_focus");
});

test("records are applied in the given order, not sorted by atMs", () => {
  // Energy is order sensitive: a break first tops up to 100, then the focus costs 5 (95).
  // Sorting by time would give focus → 95, break → 100.
  const outOfOrder = [shortBreak(200), focus(25, 100)];
  // 50 growth keeps both events inside leaf, so this case is about order only: no celebration.
  const result = sync(stateWith({ growth: 50, energy: 100, focusCompleted: 1 }), ambientWith(), outOfOrder);
  assert.equal(result.applied, true);
  assert.equal(result.state.energy, 95, "the break is settled first because it comes first in records");
  assert.equal(result.lastFocusAtMs, 100 * 1000);
  assert.equal(result.moment, null, "25 -> 25 growth is neither a stage up nor the first focus");
  assert.deepEqual([...result.state.appliedEventIds].sort(), outOfOrder.map(idOf).sort());

  // Two focuses listed newest-first: lastFocusAtMs follows records, not the clock.
  const reverse = [focus(25, 300), focus(25, 100)];
  const reversed = sync(createInitialGrowthState(), ambientWith(), reverse);
  assert.equal(reversed.lastFocusAtMs, 100 * 1000, "the last focus in record order, not the latest clock time");
  assert.equal(reversed.state.growth, 50);
  assert.equal(reversed.state.focusCompleted, 2);
  assert.equal(reversed.ambient.lastFocusCompletedAt, 100 * 1000);
});

test("lastFocusAtMs is the newest applied focus in record order, even when a later clock time is skipped", () => {
  const applied = focus(25, 500);
  const current = stateWith({ growth: 25, energy: 55, focusCompleted: 1, appliedEventIds: [idOf(applied)] });
  const records = [focus(25, 400), applied, focus(25, 600)];

  const result = sync(current, ambientWith({ lastFocusCompletedAt: 100 }), records);
  assert.equal(result.applied, true);
  assert.equal(result.state.growth, 75);
  assert.equal(result.state.focusCompleted, 3, "the already-applied record is not counted again");
  assert.equal(result.state.energy, 45);
  assert.equal(result.lastFocusAtMs, 600 * 1000);
  assert.equal(result.ambient.lastFocusCompletedAt, 600 * 1000);
});

test("a batch with only break completions leaves ambient untouched", () => {
  const ambient = deepFreeze(ambientWith({ seenReactionKeys: ["a", "b"], lastReactionAt: 123, lastFocusCompletedAt: null }));
  const result = sync(createInitialGrowthState(), ambient, [shortBreak(100), shortBreak(200, 600)]);

  assertResultShape(result);
  assert.equal(result.applied, true);
  assert.equal(result.state.breakCompleted, 2);
  assert.equal(result.state.energy, 84, "two breaks restore 12 energy each");
  assert.equal(result.state.growth, 0, "breaks never grow the pet");
  assert.equal(result.lastFocusAtMs, null);
  assert.equal(result.moment, null);
  assert.equal(result.ambient, ambient, "no focus applied, so ambient is not rewritten");
  assert.equal(result.ambient.lastReactionAt, 123);
  assert.deepEqual(result.ambient.seenReactionKeys, ["a", "b"]);
});

test("frozen inputs are never mutated and every result is a fresh object", () => {
  const current = deepFreeze(stateWith({ growth: 0, energy: 60, focusCompleted: 2, breakCompleted: 0 }));
  const ambient = deepFreeze(ambientWith({ seenReactionKeys: ["milestone_focus_2"], lastReactionAt: 31, lastFocusCompletedAt: null }));
  const records = deepFreeze([focus(150, 100)]);
  const before = snapshot({ current, ambient, records });

  const first = sync(current, ambient, records);
  const second = sync(current, ambient, records);

  assert.deepEqual(snapshot({ current, ambient, records }), before, "inputs must stay untouched");
  assert.deepEqual(snapshot(first), snapshot(second), "the function is deterministic");
  assert.notEqual(first, second, "each call returns its own result object");
  assert.notEqual(first.state, second.state);
  assert.notEqual(first.ambient, second.ambient);
  assert.notEqual(first.moment, second.moment);
  assert.notEqual(first.state, current);
  assert.notEqual(first.ambient, ambient);
  assert.notEqual(first.moment, celebrationForStageUp(current, first.state));
  assert.equal(first.moment.kind, "stage_up");
  assert.equal(first.state.growth, 150);
});

test("corrupt or missing input returns a safe no-op result instead of throwing", () => {
  const validState = stateWith({ growth: 12, focusCompleted: 1 });
  const validAmbient = ambientWith({ seenReactionKeys: ["a"], lastReactionAt: 5 });
  const corruptStates = [
    null,
    undefined,
    {},
    { ...validState, growth: Number.NaN },
    { ...validState, growth: -1 },
    { ...validState, growth: 1.5 },
    { ...validState, energy: "60" },
    { ...validState, focusCompleted: 1.5 },
    { ...validState, appliedEventIds: "history:1:focus:60" },
    { ...validState, schemaVersion: 9 },
  ];
  const corruptAmbients = [
    null,
    undefined,
    {},
    { ...validAmbient, schemaVersion: 2 },
    { ...validAmbient, seenReactionKeys: [1] },
    { ...validAmbient, lastReactionAt: "5" },
    { ...validAmbient, lastFocusCompletedAt: -1 },
  ];

  const check = (result, expectedState, expectedAmbient) => {
    assertResultShape(result);
    assertNoCelebration(result);
    assert.deepEqual(snapshot(result.state), snapshot(expectedState));
    assert.deepEqual(snapshot(result.ambient), snapshot(expectedAmbient));
  };

  // The argument itself is not an object: defaults on both sides.
  for (const input of [undefined, null, "nope", 42, [], [validState]]) {
    assert.doesNotThrow(() => check(growthFromRecords(input), createInitialGrowthState(), createInitialAmbientHistory()));
  }

  // records is not an array: usable current/ambient are preserved and nothing is applied.
  for (const records of ["nope", 42, {}, null, undefined]) {
    const input = { current: validState, ambient: validAmbient, records };
    assert.doesNotThrow(() => check(growthFromRecords(input), validState, validAmbient), `records=${JSON.stringify(records)}`);
  }

  // Damaged current: the default archive is returned (fresh, not shared), ambient survives.
  for (const current of corruptStates) {
    assert.doesNotThrow(() => check(growthFromRecords({ current, ambient: validAmbient, records: [] }), createInitialGrowthState(), validAmbient), `current=${JSON.stringify(current)}`);
  }

  // Damaged ambient: the default history is returned, current survives.
  for (const ambient of corruptAmbients) {
    assert.doesNotThrow(() => check(growthFromRecords({ current: validState, ambient, records: [] }), validState, createInitialAmbientHistory()), `ambient=${JSON.stringify(ambient)}`);
  }

  // Both sides damaged at once.
  check(growthFromRecords({ current: {}, ambient: {}, records: [] }), createInitialGrowthState(), createInitialAmbientHistory());

  // Defaults are per-call objects: two no-op results must not share them.
  const firstDefault = growthFromRecords(undefined);
  const secondDefault = growthFromRecords(undefined);
  assert.notEqual(firstDefault.state, secondDefault.state);
  assert.notEqual(firstDefault.ambient, secondDefault.ambient);
});

test("the dedupe list is trimmed only when events were really applied", () => {
  const ids = Array.from({ length: APPLIED_EVENT_ID_LIMIT + 5 }, (_, index) => `history:${1000 + index}:focus:60`);
  const current = stateWith({ growth: 25, energy: 55, focusCompleted: 1, appliedEventIds: ids });
  // 一个很窄的窗口（三条记录）：去重集合里的旧 id 可以安全裁剪到上限。
  const seen = [0, 1, 2].map(index => record("focus", 60, 1000 + index));

  const allSeen = sync(current, ambientWith(), seen);
  assert.equal(allSeen.applied, false);
  assert.equal(allSeen.state, current);
  assert.equal(allSeen.state.appliedEventIds.length, ids.length, "a no-op sync must not trim ids that may still be observed");

  const fresh = sync(current, ambientWith(), [...seen, record("focus", 60, 2000)]);
  assert.equal(fresh.applied, true);
  assert.equal(fresh.state.appliedEventIds.length, APPLIED_EVENT_ID_LIMIT);
  assert.ok(fresh.state.appliedEventIds.includes("history:2000:focus:60"), "the newly applied id is never trimmed away");
  assert.equal(fresh.state.appliedEventIds[0], ids[6], "only the oldest ids are dropped, the newest ones stay");
  assert.deepEqual(fresh.state.appliedEventIds, trimAppliedEventIds(fresh.state).appliedEventIds);
});

/** Deterministic LCG so the faithfulness comparison is reproducible. */
function makeRandom(seed) {
  let value = seed % 2147483647;
  return () => {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  };
}

/**
 * The inline loop from App.tsx (the effect around “完成一轮专注/休息后记入成长档案”) transcribed
 * verbatim into a plain function. growthFromRecords must reproduce it exactly.
 */
function appInlineReference(current, ambient, records) {
  let next = current;
  let applied = false;
  let celebrated = false;
  let lastFocusAtMs = null;
  let moment = null;
  for (const item of records) {
    const event = growthEventFromCompletion(item);
    if (event === null) continue;
    if (next.appliedEventIds.includes(event.id)) continue;
    const previous = next;
    next = applyGrowthEvent(next, event);
    applied = true;
    if (event.kind === "focus_completed") {
      lastFocusAtMs = event.atMs;
      if (!celebrated) {
        const candidate = celebrationForStageUp(previous, next) ?? celebrationForFirstFocus(previous, next);
        if (candidate) { moment = candidate; celebrated = true; }
      }
    }
  }
  if (!applied) return { state: current, ambient, applied: false, lastFocusAtMs: null, moment: null };
  return {
    state: trimAppliedEventIds(next),
    ambient: lastFocusAtMs === null ? ambient : { ...ambient, lastFocusCompletedAt: lastFocusAtMs },
    applied: true,
    lastFocusAtMs,
    moment,
  };
}

test("the extracted function reproduces the App effect exactly on generated batches", () => {
  const rng = makeRandom(20261227);
  const kinds = ["focus", "focus", "focus", "short_break", "long_break", "break", "unknown"];
  const secondsPool = [0, 0.5, 59, 60, 1500, 3600, 9000];

  for (let round = 0; round < 300; round += 1) {
    const count = Math.floor(rng() * 8);
    const records = [];
    for (let index = 0; index < count; index += 1) {
      const roll = rng();
      if (roll < 0.08) { records.push(null); continue; }
      if (roll < 0.16) { records.push({}); continue; }
      records.push({
        kind: kinds[Math.floor(rng() * kinds.length)],
        elapsedSeconds: secondsPool[Math.floor(rng() * secondsPool.length)],
        endedAt: 1700000000 + Math.floor(rng() * 400),
      });
    }

    const appliedEventIds = [];
    for (const item of records) {
      const event = growthEventFromCompletion(item);
      if (event && rng() < 0.35) appliedEventIds.push(event.id);
    }

    const growth = Math.floor(rng() * 300);
    const current = {
      schemaVersion: GROWTH_SCHEMA_VERSION,
      growth,
      energy: Math.floor(rng() * 160) - 30,
      stage: stageForGrowth(growth),
      focusCompleted: Math.floor(rng() * 6),
      breakCompleted: Math.floor(rng() * 6),
      appliedEventIds,
    };
    const ambient = {
      schemaVersion: 1,
      seenReactionKeys: ["a", "b", "c"].slice(0, Math.floor(rng() * 4)),
      lastReactionAt: rng() < 0.5 ? null : Math.floor(rng() * 100000),
      lastFocusCompletedAt: rng() < 0.5 ? null : Math.floor(rng() * 100000),
    };

    const actual = sync(current, ambient, records);
    const expected = appInlineReference(current, ambient, records);
    assert.deepEqual(snapshot(actual), snapshot(expected), `round ${round}: ${JSON.stringify({ current, ambient, records })}`);
  }
});

test("growthSync.ts stays a pure, dependency-light module", () => {
  const source = sourceWithoutComments("growthSync.ts");
  for (const forbidden of [
    "Math.random",
    "Date.now",
    "performance.now",
    "new Date",
    "window.",
    "document.",
    "localStorage",
    "sessionStorage",
    "requestAnimationFrame",
    "fetch(",
    "setTimeout",
    "@tauri-apps",
    "invoke(",
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden} in growthSync.ts`);
  }
  const specifiers = [...source.matchAll(/from\s+"([^"]+)"/g)].map(match => match[1]).sort();
  assert.deepEqual(specifiers, ["./celebrationMoments.ts", "./growth.ts", "./growthStore.ts"], "only the growth modules may be imported");
  assert.equal(CJK.test(source), false, "growthSync.ts must not hardcode user-facing copy");
  assert.match(source, /export function growthFromRecords/);
});

test("a 7-day window wider than the dedupe limit never re-applies trimmed records", () => {
  // 206 条完成行 > 200 条去重上限：旧实现会在下一轮把被裁掉的 6 条当成新事件再次计入。
  const records = Array.from({ length: 206 }, (_, index) => focus(25, 2_000_000_000 + index));
  const current = stateWith({
    growth: 0,
    energy: 60,
    focusCompleted: 200,
    appliedEventIds: records.slice(0, 200).map(idOf),
  });
  const ambient = ambientWith();

  const first = growthFromRecords({ current, ambient, records });
  assert.equal(first.applied, true);
  assert.equal(first.state.growth, 6 * 25, "only the six unseen records grow the pet");
  assert.equal(first.state.focusCompleted, 206);
  assert.ok(
    first.state.appliedEventIds.length >= records.length,
    `the window's ids must survive trimming (got ${first.state.appliedEventIds.length})`,
  );
  assert.ok(records.every(item => first.state.appliedEventIds.includes(idOf(item))), "every window id is remembered");

  // 第二轮观察同一批记录：必须完全是 no-op。
  const second = growthFromRecords({ current: first.state, ambient: first.ambient, records });
  assert.equal(second.applied, false);
  assert.equal(second.state.growth, first.state.growth);
  assert.equal(second.state.focusCompleted, first.state.focusCompleted);
  assert.equal(second.lastFocusAtMs, null);
  assert.equal(second.moment, null);

  // 第三轮：再确认去重集合在窗口 > limit 时仍完整保留（不被 200 条上限裁掉）。
  const third = growthFromRecords({ current: second.state, ambient: second.ambient, records });
  assert.equal(third.applied, false);
});
