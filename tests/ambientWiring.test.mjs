import test from "node:test";
import assert from "node:assert/strict";
import { AMBIENT_MILESTONES } from "../src/ambient.ts";
import { ambientUiLines } from "../src/lines.ts";
import {
  AMBIENT_REACTION_HISTORY_LIMIT,
  ambientBubble,
  ambientCandidate,
  rememberReaction,
} from "../src/ambientWiring.ts";

const REACTION_IDS = [
  "time_of_day_morning",
  "time_of_day_noon",
  "time_of_day_evening",
  "time_of_day_late_night",
  ...AMBIENT_MILESTONES.map(milestone => milestone.id),
  "idle_return",
];

function localTime(hour, minute = 0, day = 15) {
  return new Date(2026, 0, day, hour, minute, 0, 0);
}

function source(overrides = {}) {
  return {
    now: localTime(9),
    mode: "idle_companion",
    suppressed: false,
    focusCount: 0,
    breakCount: 0,
    lastFocusCompletedAt: null,
    lastReactionAt: null,
    seenReactionKeys: [],
    ...overrides,
  };
}

/** Minimal reaction shape for presentation / history tests; evaluateAmbient supplies the real ones. */
function reaction(id, overrides = {}) {
  return {
    id,
    kind: "time_of_day",
    priority: 100,
    dedupeKey: `${id}:2026-01-15`,
    reason: "test",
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

test("every ambient reaction id has registered user-visible copy", () => {
  assert.equal(new Set(REACTION_IDS).size, REACTION_IDS.length);
  for (const id of REACTION_IDS) {
    assert.equal(typeof ambientUiLines[id], "string", `${id} should be registered in ambientUiLines`);
    assert.ok(ambientUiLines[id].length > 0, `${id} should not be empty`);
    assert.equal(ambientBubble(reaction(id)), ambientUiLines[id]);
  }
});

test("missing or unknown reactions map to null instead of throwing", () => {
  assert.equal(ambientBubble(null), null);
  assert.equal(ambientBubble(undefined), null);
  assert.equal(ambientBubble({}), null);
  assert.equal(ambientBubble(reaction("")), null);
  assert.equal(ambientBubble({ id: 42 }), null);
  assert.equal(ambientBubble(reaction("milestone_focus_999")), null);
  // Prototype names must not leak through as copy.
  for (const id of ["toString", "hasOwnProperty", "__proto__", "constructor"]) {
    assert.equal(ambientBubble(reaction(id)), null);
  }
});

test("an idle companion gets the local time-of-day reaction and its copy", () => {
  const candidate = ambientCandidate(source());
  assert.ok(candidate);
  assert.equal(candidate.id, "time_of_day_morning");
  assert.equal(candidate.kind, "time_of_day");
  assert.equal(candidate.dedupeKey, "time_of_day_morning:2026-01-15");
  assert.equal(ambientBubble(candidate), ambientUiLines.time_of_day_morning);
});

test("cumulative milestones are evaluated through the adapter", () => {
  const focus = ambientCandidate(source({ focusCount: 10 }));
  assert.ok(focus);
  assert.equal(focus.id, "milestone_focus_10");
  assert.equal(focus.kind, "milestone");
  assert.equal(ambientBubble(focus), ambientUiLines.milestone_focus_10);

  const breakMilestone = ambientCandidate(source({ mode: "rest_interactive", breakCount: 10 }));
  assert.ok(breakMilestone);
  assert.equal(breakMilestone.id, "milestone_break_10");
  assert.equal(ambientBubble(breakMilestone), ambientUiLines.milestone_break_10);

  // Rest interaction allows milestones only, never the time-of-day reaction.
  assert.equal(ambientCandidate(source({ mode: "rest_interactive" })), null);
  assert.equal(ambientCandidate(source({ mode: "rest_interactive", focusCount: 3, breakCount: 3 })), null);
});

test("suppressed, silent focus and hidden modes return no candidate", () => {
  for (const overrides of [
    { mode: "silent_focus" },
    { mode: "hidden" },
    { suppressed: true },
    { mode: "silent_focus", suppressed: true },
  ]) {
    assert.equal(ambientCandidate(source(overrides)), null);
  }
});

test("the 30 minute cooldown is honored through the adapter", () => {
  const now = localTime(9);
  assert.equal(
    ambientCandidate(source({ now, lastReactionAt: new Date(now.getTime() - 5 * 60 * 1000) })),
    null,
  );
  const allowed = ambientCandidate(source({ now, lastReactionAt: now.getTime() - 30 * 60 * 1000 }));
  assert.equal(allowed?.id, "time_of_day_morning");
});

test("idle_return is offered after 24 quiet hours and deduped for the local day", () => {
  const now = localTime(9);
  const oldFocus = new Date(now.getTime() - 25 * 60 * 60 * 1000);
  const candidate = ambientCandidate(source({ now, lastFocusCompletedAt: oldFocus }));
  assert.ok(candidate);
  assert.equal(candidate.id, "idle_return");
  assert.equal(ambientBubble(candidate), ambientUiLines.idle_return);

  // Once consumed, idle_return is not offered again for the same local day; the
  // ordinary time-of-day reaction may still appear (it has its own daily key).
  const seen = rememberReaction([], candidate);
  const next = ambientCandidate(source({ now, lastFocusCompletedAt: oldFocus, seenReactionKeys: seen }));
  assert.ok(next);
  assert.equal(next.id, "time_of_day_morning");
});

test("malformed ambient sources return null without throwing", () => {
  const invalid = [
    undefined,
    null,
    42,
    "sources",
    [],
    source({ now: new Date(Number.NaN) }),
    source({ now: "2026-01-15" }),
    source({ mode: "bogus" }),
    source({ focusCount: -1 }),
    source({ breakCount: 1.5 }),
    source({ seenReactionKeys: [1] }),
    source({ lastReactionAt: new Date(Number.NaN) }),
    source({ lastFocusCompletedAt: "yesterday" }),
    source({ suppressed: "yes" }),
  ];

  for (const value of invalid) {
    let candidate;
    assert.doesNotThrow(() => { candidate = ambientCandidate(value); });
    assert.equal(candidate, null);
  }
});

test("extra application state fields are ignored instead of failing the rules", () => {
  const extra = { ...source(), minuteOfDay: 9 * 60, character: "tomato", history: [] };
  assert.deepEqual(ambientCandidate(extra), ambientCandidate(source()));
});

test("the adapter is pure: frozen input works and repeated calls agree", () => {
  const frozen = deepFreeze(source());
  const first = ambientCandidate(frozen);
  const second = ambientCandidate(frozen);
  assert.deepEqual(first, second);
  assert.equal(ambientBubble(first), ambientUiLines.time_of_day_morning);
  assert.deepEqual(frozen, source());
});

test("rememberReaction keeps the newest reaction key and makes it dedupe", () => {
  const candidate = ambientCandidate(source());
  assert.ok(candidate);

  const history = rememberReaction([], candidate);
  assert.deepEqual(history, [candidate.dedupeKey]);
  assert.equal(ambientCandidate(source({ seenReactionKeys: history })), null);

  // A new local day produces a new dedupe key, so the same time-of-day reaction returns.
  const nextDay = ambientCandidate(source({ now: localTime(9, 0, 16), seenReactionKeys: history }));
  assert.ok(nextDay);
  assert.equal(nextDay.id, "time_of_day_morning");
  assert.notEqual(nextDay.dedupeKey, candidate.dedupeKey);
});

test("rememberReaction keeps milestones unique forever", () => {
  const milestone = ambientCandidate(source({ focusCount: 1 }));
  assert.ok(milestone);
  assert.equal(milestone.id, "milestone_focus_1");

  const history = rememberReaction([], milestone);
  // rest_interactive only allows milestones, so the consumed milestone yields null.
  assert.equal(ambientCandidate(source({ mode: "rest_interactive", focusCount: 1, seenReactionKeys: history })), null);
  // A later count is a different (or no) milestone.
  assert.equal(ambientCandidate(source({ mode: "rest_interactive", focusCount: 2, seenReactionKeys: history })), null);
  // In idle mode the milestone is skipped and the ordinary time-of-day reaction can still appear.
  assert.equal(ambientCandidate(source({ focusCount: 1, seenReactionKeys: history }))?.id, "time_of_day_morning");
});

test("rememberReaction dedupes, keeps the most recent occurrence and is bounded", () => {
  assert.equal(AMBIENT_REACTION_HISTORY_LIMIT, 20);

  // Default cap keeps only the newest 20 of 26 keys.
  const shown = Array.from({ length: 25 }, (_, index) => `key-${index}`);
  const history = rememberReaction(shown, reaction("idle_return", { dedupeKey: "key-25" }));
  assert.equal(history.length, AMBIENT_REACTION_HISTORY_LIMIT);
  assert.equal(history[history.length - 1], "key-25");
  assert.equal(history[0], "key-6");
  assert.equal(history.includes("key-0"), false);
  assert.equal(history.includes("key-5"), false);

  // Explicit bound.
  assert.deepEqual(rememberReaction(["a", "b", "c", "d"], reaction("idle_return", { dedupeKey: "e" }), 3), ["c", "d", "e"]);

  // Dedupe keeps the latest position of each key.
  assert.deepEqual(rememberReaction(["a", "b", "a"], null), ["b", "a"]);
  assert.deepEqual(rememberReaction(["a", "b"], reaction("idle_return", { dedupeKey: "a" })), ["b", "a"]);
  assert.deepEqual(rememberReaction(["a", "b", "a"], reaction("idle_return", { dedupeKey: "c" })), ["b", "a", "c"]);

  // No reaction just dedupes and bounds the existing keys.
  assert.deepEqual(rememberReaction(["x", "y"], null), ["x", "y"]);
  assert.deepEqual(rememberReaction([], null), []);
});

test("rememberReaction never mutates its inputs and returns a new array", () => {
  const shown = deepFreeze(["a", "b"]);
  const frozenReaction = deepFreeze(reaction("idle_return", { dedupeKey: "c" }));
  const history = rememberReaction(shown, frozenReaction);

  assert.deepEqual(history, ["a", "b", "c"]);
  assert.deepEqual(shown, ["a", "b"]);
  assert.notEqual(history, shown);
  assert.deepEqual(frozenReaction, reaction("idle_return", { dedupeKey: "c" }));
});

test("rememberReaction safely degrades on malformed shown, reaction and limit", () => {
  // Non-string or empty entries are dropped.
  assert.deepEqual(rememberReaction(["a", 1, null, "", "b"], null), ["a", "b"]);
  // Non-array shown is treated as empty.
  assert.deepEqual(rememberReaction(undefined, reaction("idle_return", { dedupeKey: "k" })), ["k"]);
  assert.deepEqual(rememberReaction("abc", reaction("idle_return", { dedupeKey: "k" })), ["k"]);
  assert.deepEqual(rememberReaction(null, null), []);
  // Reactions without a usable key are ignored.
  assert.deepEqual(rememberReaction(["a"], {}), ["a"]);
  assert.deepEqual(rememberReaction(["a"], { dedupeKey: "" }), ["a"]);
  assert.deepEqual(rememberReaction(["a"], { dedupeKey: 5 }), ["a"]);
  // Invalid limits fall back to the default bound.
  const shown = Array.from({ length: 25 }, (_, index) => `v${index}`);
  for (const limit of [0, -1, Number.NaN, 1.5, Infinity, "5", null]) {
    assert.equal(rememberReaction(shown, null, limit).length, AMBIENT_REACTION_HISTORY_LIMIT, `limit ${String(limit)}`);
  }
});
