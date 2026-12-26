import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  POLL_DELAY_ACTIVE_MS,
  POLL_DELAY_BUSY_MS,
  POLL_DELAY_FALLBACK_MS,
  POLL_DELAY_HIDDEN_MS,
  POLL_DELAY_SETTLED_MS,
  POLL_DELAY_UNFOCUSED_MS,
  nextPollState,
  pollDelay,
} from "../src/polling.ts";

const REASONS = ["active", "hidden", "settled", "busy"];
const PLAN_KEYS = ["delayMs", "reason"];
const CONTEXT_KEYS = ["busy", "focused", "hidden", "settled"];

function makeContext(overrides = {}) {
  return { hidden: false, settled: false, busy: false, focused: true, ...overrides };
}

/** Every boolean combination of the four signals: 16 contexts. */
function allContexts() {
  const contexts = [];
  for (const hidden of [false, true]) {
    for (const settled of [false, true]) {
      for (const busy of [false, true]) {
        for (const focused of [false, true]) {
          contexts.push({ hidden, settled, busy, focused });
        }
      }
    }
  }
  return contexts;
}

/** Independent statement of the documented precedence and cadences. */
function expectedPlan({ hidden, settled, busy, focused }) {
  if (busy) return { delayMs: 500, reason: "busy" };
  if (hidden) return { delayMs: 5000, reason: "hidden" };
  if (settled) return { delayMs: 3000, reason: "settled" };
  return { delayMs: focused ? 1000 : 1500, reason: "active" };
}

function assertPlanShape(plan) {
  assert.ok(plan !== null && typeof plan === "object" && !Array.isArray(plan));
  assert.deepEqual(Object.keys(plan).sort(), PLAN_KEYS);
  assert.ok(Number.isInteger(plan.delayMs), `delayMs is not an integer: ${plan.delayMs}`);
  assert.ok(plan.delayMs >= 500 && plan.delayMs <= 5000, `delayMs out of range: ${plan.delayMs}`);
  assert.ok(REASONS.includes(plan.reason), `unknown reason: ${plan.reason}`);
}

function assertContextShape(context) {
  assert.ok(context !== null && typeof context === "object" && !Array.isArray(context));
  assert.deepEqual(Object.keys(context).sort(), CONTEXT_KEYS);
  for (const key of CONTEXT_KEYS) {
    assert.equal(typeof context[key], "boolean", `${key} is not boolean`);
  }
}

/** Human-readable label that also survives null-prototype objects. */
function label(value) {
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch {
    return "<unprintable>";
  }
}

test("exports the documented cadence constants", () => {
  assert.equal(POLL_DELAY_BUSY_MS, 500);
  assert.equal(POLL_DELAY_ACTIVE_MS, 1000);
  assert.equal(POLL_DELAY_FALLBACK_MS, 1000);
  assert.equal(POLL_DELAY_UNFOCUSED_MS, 1500);
  assert.equal(POLL_DELAY_SETTLED_MS, 3000);
  assert.equal(POLL_DELAY_HIDDEN_MS, 5000);
  assert.ok(POLL_DELAY_BUSY_MS < POLL_DELAY_ACTIVE_MS);
  assert.ok(POLL_DELAY_ACTIVE_MS <= POLL_DELAY_UNFOCUSED_MS);
  assert.ok(POLL_DELAY_UNFOCUSED_MS < POLL_DELAY_SETTLED_MS);
  assert.ok(POLL_DELAY_SETTLED_MS < POLL_DELAY_HIDDEN_MS);
});

test("returns the documented cadence for each branch", () => {
  assert.deepEqual(pollDelay(makeContext({ focused: true })), { delayMs: 1000, reason: "active" });
  assert.deepEqual(pollDelay(makeContext({ focused: false })), { delayMs: 1500, reason: "active" });
  assert.deepEqual(
    pollDelay(makeContext({ settled: true, focused: true })),
    { delayMs: 3000, reason: "settled" },
  );
  assert.deepEqual(
    pollDelay(makeContext({ settled: true, focused: false })),
    { delayMs: 3000, reason: "settled" },
  );
  assert.deepEqual(
    pollDelay(makeContext({ hidden: true, focused: true })),
    { delayMs: 5000, reason: "hidden" },
  );
  assert.deepEqual(
    pollDelay(makeContext({ hidden: true, focused: false })),
    { delayMs: 5000, reason: "hidden" },
  );
  assert.deepEqual(pollDelay(makeContext({ busy: true })), { delayMs: 500, reason: "busy" });
});

test("busy outranks hidden, settled and focus", () => {
  for (const hidden of [false, true]) {
    for (const settled of [false, true]) {
      for (const focused of [false, true]) {
        const plan = pollDelay(makeContext({ hidden, settled, busy: true, focused }));
        assert.deepEqual(plan, { delayMs: 500, reason: "busy" });
      }
    }
  }
  // The classic precedence conflict: an action in flight while the surface hid.
  assert.deepEqual(
    pollDelay(makeContext({ hidden: true, busy: true })),
    { delayMs: 500, reason: "busy" },
  );
});

test("hidden outranks settled and focus, but never busy", () => {
  for (const settled of [false, true]) {
    for (const focused of [false, true]) {
      const plan = pollDelay(makeContext({ hidden: true, settled, busy: false, focused }));
      assert.deepEqual(plan, { delayMs: 5000, reason: "hidden" });
    }
  }
  assert.notEqual(pollDelay(makeContext({ hidden: true, busy: true })).reason, "hidden");
});

test("settled outranks focus", () => {
  for (const focused of [false, true]) {
    const plan = pollDelay(makeContext({ hidden: false, settled: true, busy: false, focused }));
    assert.deepEqual(plan, { delayMs: 3000, reason: "settled" });
  }
});

test("exhaustive: every boolean combination matches the documented precedence", () => {
  const contexts = allContexts();
  assert.equal(contexts.length, 16);
  for (const context of contexts) {
    const plan = pollDelay(context);
    assertPlanShape(plan);
    assert.deepEqual(plan, expectedPlan(context), `context ${JSON.stringify(context)}`);
  }
});

test("delay stays an integer inside 500..5000 for every valid context", () => {
  for (const context of allContexts()) {
    assertPlanShape(pollDelay(context));
  }
});

test("malformed or incomplete contexts fail safe to 1000 ms and never throw", () => {
  const malformed = [
    undefined,
    null,
    0,
    42,
    "",
    "hidden",
    true,
    [],
    [false, false, false, false],
    {},
    Object.create(null),
    // Missing individual fields while the others are meaningful.
    { hidden: true, settled: true, busy: true },
    { settled: true, busy: true, focused: true },
    { hidden: true, busy: true, focused: true },
    { hidden: true, settled: true, focused: true },
    { hidden: true, settled: true, busy: true },
    // Present but not booleans: truthy and falsy lookalikes must not be coerced.
    { hidden: 1, settled: false, busy: false, focused: true },
    { hidden: "true", settled: false, busy: false, focused: true },
    { hidden: null, settled: false, busy: false, focused: true },
    { hidden: false, settled: 0, busy: false, focused: true },
    { hidden: false, settled: false, busy: 1, focused: true },
    { hidden: false, settled: false, busy: false, focused: "yes" },
    { hidden: false, settled: false, busy: false, focused: undefined },
  ];
  for (const input of malformed) {
    let plan;
    assert.doesNotThrow(() => { plan = pollDelay(input); }, `threw for ${label(input)}`);
    assert.deepEqual(plan, { delayMs: 1000, reason: "active" }, `input ${label(input)}`);
    assert.equal(plan.delayMs, POLL_DELAY_FALLBACK_MS);
    // Must never be misread as hidden (starves the loop) or busy (spins it).
    assert.notEqual(plan.reason, "hidden");
    assert.notEqual(plan.reason, "busy");
  }
});

test("ignores unknown extra keys so a larger state object can be spread in", () => {
  const context = makeContext({ settled: true, extra: "ignored", revision: 7, nested: { a: 1 } });
  assert.deepEqual(pollDelay(context), { delayMs: 3000, reason: "settled" });
  assert.deepEqual(pollDelay({ ...context, hidden: true }), { delayMs: 5000, reason: "hidden" });
});

test("is deterministic and keeps no state between calls", () => {
  const first = makeContext({ settled: true });
  const second = makeContext({ hidden: true });
  assert.deepEqual(pollDelay(first), pollDelay(first));
  assert.deepEqual(pollDelay(first), { delayMs: 3000, reason: "settled" });
  assert.deepEqual(pollDelay(second), { delayMs: 5000, reason: "hidden" });
  // A previously seen context must not influence a later call.
  assert.deepEqual(pollDelay(first), { delayMs: 3000, reason: "settled" });
});

test("does not mutate its input, even when the input is frozen", () => {
  for (const context of allContexts()) {
    const snapshot = JSON.stringify(context);
    const frozen = Object.freeze({ ...context });
    const plan = pollDelay(frozen);
    assertPlanShape(plan);
    assert.deepEqual(plan, expectedPlan(context));
    assert.equal(JSON.stringify(frozen), snapshot);
    assert.equal(JSON.stringify(context), snapshot);
    assert.deepEqual(Object.keys(frozen).sort(), CONTEXT_KEYS);
  }
});

test("pollDelay source reads no clock, page or global state", async () => {
  const forbidden = [
    /\bDate\b/,
    /\bperformance\b/,
    /\bdocument\b/,
    /\bwindow\b/,
    /\bglobalThis\b/,
    /\brequestAnimationFrame\b/,
    /\bsetInterval\b/,
    /\bsetTimeout\b/,
    /\bMath\.random\b/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bnavigator\b/,
    /\bconsole\b/,
    /\bfetch\b/,
  ];
  const raw = await readFile(new URL("../src/polling.ts", import.meta.url), "utf8");
  // Comment prose may legitimately name the clock/paging APIs it promises not
  // to use; only executable code matters, so strip comments before scanning.
  const source = raw.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  for (const pattern of forbidden) {
    const match = source.match(pattern);
    assert.equal(match, null, `polling.ts must not reference ${pattern}`);
  }
});

test("nextPollState clears busy and carries the surface signals", () => {
  const context = makeContext({ hidden: false, settled: true, busy: true, focused: false });
  const plan = pollDelay(context);
  assert.deepEqual(plan, { delayMs: 500, reason: "busy" });
  const next = nextPollState(context, plan);
  assertContextShape(next);
  assert.deepEqual(next, { hidden: false, settled: true, busy: false, focused: false });
  assert.deepEqual(pollDelay(next), { delayMs: 3000, reason: "settled" });
  // The original context is untouched.
  assert.deepEqual(context, { hidden: false, settled: true, busy: true, focused: false });
});

test("nextPollState keeps the hidden and focused signals for non-busy plans", () => {
  const hidden = makeContext({ hidden: true, focused: false });
  const hiddenNext = nextPollState(hidden, pollDelay(hidden));
  assert.deepEqual(hiddenNext, { hidden: true, settled: false, busy: false, focused: false });
  assert.deepEqual(pollDelay(hiddenNext), { delayMs: 5000, reason: "hidden" });

  const active = makeContext({ hidden: false, settled: false, focused: true });
  const activeNext = nextPollState(active, pollDelay(active));
  assert.deepEqual(activeNext, { hidden: false, settled: false, busy: false, focused: true });
  assert.deepEqual(pollDelay(activeNext), { delayMs: 1000, reason: "active" });
});

test("nextPollState fails safe on an invalid context or plan", () => {
  const failSafe = { hidden: false, settled: false, busy: false, focused: true };
  const invalidContexts = [
    undefined,
    null,
    42,
    "hidden",
    [],
    {},
    { busy: true },
    { hidden: "true" },
  ];
  const validPlan = { delayMs: 500, reason: "busy" };
  for (const context of invalidContexts) {
    const next = nextPollState(context, validPlan);
    assertContextShape(next);
    assert.deepEqual(next, failSafe, `context ${label(context)}`);
    assert.deepEqual(pollDelay(next), { delayMs: POLL_DELAY_FALLBACK_MS, reason: "active" });
  }
  const invalidPlans = [
    undefined,
    null,
    {},
    { delayMs: 500 },
    { reason: "busy" },
    { delayMs: "500", reason: "busy" },
    { delayMs: 500.5, reason: "busy" },
    { delayMs: 200, reason: "active" },
    { delayMs: 6000, reason: "hidden" },
    { delayMs: 1000, reason: "fast" },
    [],
  ];
  for (const plan of invalidPlans) {
    const next = nextPollState(makeContext({ hidden: true, busy: true }), plan);
    assertContextShape(next);
    assert.deepEqual(next, failSafe, `plan ${label(plan)}`);
    assert.deepEqual(pollDelay(next), { delayMs: POLL_DELAY_FALLBACK_MS, reason: "active" });
  }
});

test("nextPollState never mutates its arguments and is deterministic", () => {
  const context = Object.freeze(makeContext({ settled: true, busy: true, focused: true }));
  const plan = Object.freeze({ delayMs: 500, reason: "busy" });
  const next = nextPollState(context, plan);
  assert.deepEqual(next, { hidden: false, settled: true, busy: false, focused: true });
  assert.deepEqual(context, { hidden: false, settled: true, busy: true, focused: true });
  assert.deepEqual(plan, { delayMs: 500, reason: "busy" });
  assert.deepEqual(nextPollState(context, plan), next);
});
