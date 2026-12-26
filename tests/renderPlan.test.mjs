import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { planAppRender, describeRenderPlan } from "../src/renderPlan.ts";
import { IDLE_SETTLE_MS, planRender } from "../src/renderScheduler.ts";
import { decideCompanion } from "../src/companion.ts";

const MODES = ["silent_focus", "idle_companion", "rest_interactive", "hidden"];
const STATUSES = ["ready", "running", "paused", "completed"];
const PHASES = ["focus", "short_break", "long_break"];
const PLAN_KEYS = ["fps", "frameIntervalMs", "mode", "reason", "settleAtMs", "shouldAnimate"];
const SCHEDULER_REASONS = [
  "invalid_input",
  "not_visible",
  "fullscreen",
  "screen_locked",
  "mode_hidden",
  "reduced_motion",
  "throttled",
  "dragging",
  "rest_interactive",
  "silent_focus",
  "idle_companion",
  "idle_settled",
];
// The adapter has no source for these scheduler signals, so it must never emit them.
const UNSOURCED_REASONS = ["fullscreen", "screen_locked", "throttled"];

function makeInput(overrides = {}) {
  return {
    visible: true,
    hidden: false,
    timerStatus: "ready",
    timerPhase: "focus",
    interacting: false,
    reducedMotion: false,
    nowMs: 1000,
    lastActivityMs: 1000,
    ...overrides,
  };
}

/** Independent statement of the documented mode mapping. */
function expectedMode({ hidden, timerStatus, timerPhase }) {
  if (hidden === true) return "hidden";
  if (timerStatus === "running" && timerPhase === "focus") return "silent_focus";
  if (timerStatus === "running") return "rest_interactive";
  return "idle_companion";
}

function expectedIdleMs({ nowMs = 0, lastActivityMs }) {
  if (lastActivityMs === undefined || lastActivityMs === null) return 0;
  const elapsed = nowMs - lastActivityMs;
  if (!Number.isFinite(elapsed)) return Number.MAX_SAFE_INTEGER;
  return elapsed > 0 ? elapsed : 0;
}

/** Independent statement of the documented mapping onto renderScheduler. */
function expectedSchedule(input) {
  return planRender({
    visible: input.visible,
    fullscreen: false,
    screenLocked: false,
    mode: expectedMode(input),
    idleMs: expectedIdleMs(input),
    dragging: input.interacting,
    reducedMotion: input.reducedMotion,
    throttled: false,
  });
}

function assertCoherent(plan) {
  assert.ok(MODES.includes(plan.mode), `unknown mode ${plan.mode}`);
  assert.ok([0, 30, 60].includes(plan.fps), `unexpected fps ${plan.fps}`);
  assert.equal(plan.frameIntervalMs === null, plan.fps === 0, "interval must be null exactly at fps 0");
  if (plan.fps > 0) {
    assert.equal(plan.frameIntervalMs, Math.round(1000 / plan.fps));
    assert.ok(Math.abs(plan.frameIntervalMs - 1000 / plan.fps) <= 0.5);
  }
  assert.equal(plan.shouldAnimate, plan.fps > 0);
  assert.ok(SCHEDULER_REASONS.includes(plan.reason), `unknown reason ${plan.reason}`);
  assert.equal(UNSOURCED_REASONS.includes(plan.reason), false, `unsourced reason ${plan.reason}`);
  if (plan.settleAtMs !== null) assert.ok(Number.isFinite(plan.settleAtMs));
  assert.deepEqual(Object.keys(plan).sort(), PLAN_KEYS);
}

function assertInvalid(plan) {
  assert.equal(plan.reason, "invalid_input");
  assert.equal(plan.mode, "idle_companion");
  assert.equal(plan.fps, 0);
  assert.equal(plan.frameIntervalMs, null);
  assert.equal(plan.settleAtMs, null);
  assert.equal(plan.shouldAnimate, false);
}

test("derives the four companion modes from hidden, timer status and timer phase", () => {
  assert.equal(planAppRender(makeInput({ hidden: true })).mode, "hidden");
  assert.equal(planAppRender(makeInput({ hidden: true, timerStatus: "running" })).mode, "hidden");
  for (const timerPhase of ["focus", "short_break", "long_break"]) {
    assert.equal(
      planAppRender(makeInput({ timerStatus: "running", timerPhase })).mode,
      timerPhase === "focus" ? "silent_focus" : "rest_interactive",
    );
  }
  for (const timerStatus of ["ready", "paused", "completed"]) {
    assert.equal(planAppRender(makeInput({ timerStatus })).mode, "idle_companion");
    assert.equal(
      planAppRender(makeInput({ timerStatus, timerPhase: "short_break" })).mode,
      "idle_companion",
    );
  }
  for (const timerStatus of STATUSES) {
    for (const timerPhase of PHASES) {
      const plan = planAppRender(makeInput({ timerStatus, timerPhase }));
      assert.equal(plan.mode, expectedMode({ hidden: false, timerStatus, timerPhase }));
      assertCoherent(plan);
    }
  }
});

test("hidden is a hard stop that keeps the hidden mode label and requests no frames", () => {
  for (const overrides of [
    { hidden: true },
    { hidden: true, timerStatus: "running", timerPhase: "focus" },
    { hidden: true, timerStatus: "running", timerPhase: "long_break" },
    { hidden: true, interacting: true },
    { hidden: true, reducedMotion: true },
    { hidden: true, nowMs: 90000, lastActivityMs: 0 },
  ]) {
    const plan = planAppRender(makeInput(overrides));
    assertCoherent(plan);
    assert.equal(plan.mode, "hidden");
    assert.equal(plan.fps, 0);
    assert.equal(plan.reason, "mode_hidden");
    assert.equal(plan.shouldAnimate, false);
    assert.equal(plan.settleAtMs, null);
  }
});

test("each mode requests the frame plan that renderScheduler owns", () => {
  const silentFocus = planAppRender(makeInput({ timerStatus: "running", timerPhase: "focus" }));
  assert.equal(silentFocus.mode, "silent_focus");
  assert.equal(silentFocus.fps, 30);
  assert.equal(silentFocus.reason, "silent_focus");
  assert.equal(silentFocus.shouldAnimate, true);
  assert.equal(silentFocus.settleAtMs, null);

  for (const timerPhase of ["short_break", "long_break"]) {
    const rest = planAppRender(makeInput({ timerStatus: "running", timerPhase }));
    assert.equal(rest.mode, "rest_interactive");
    assert.equal(rest.fps, 30);
    assert.equal(rest.reason, "rest_interactive");
    assert.equal(rest.settleAtMs, null);
  }

  const idle = planAppRender(makeInput());
  assert.equal(idle.mode, "idle_companion");
  assert.equal(idle.fps, 30);
  assert.equal(idle.reason, "idle_companion");
  assert.equal(idle.shouldAnimate, true);
  assert.equal(idle.settleAtMs, 1000 + IDLE_SETTLE_MS);

  const notVisible = planAppRender(makeInput({ visible: false }));
  assert.equal(notVisible.mode, "idle_companion");
  assert.equal(notVisible.fps, 0);
  assert.equal(notVisible.reason, "not_visible");
  assert.equal(notVisible.shouldAnimate, false);
});

test("frame intervals are whole milliseconds around 16.7ms at 60fps and 33.3ms at 30fps", () => {
  const sixty = planAppRender(makeInput({ interacting: true }));
  assert.equal(sixty.fps, 60);
  assert.equal(sixty.frameIntervalMs, Math.round(1000 / 60));
  assert.ok(Math.abs(sixty.frameIntervalMs - 1000 / 60) <= 0.5);

  const thirty = planAppRender(makeInput());
  assert.equal(thirty.fps, 30);
  assert.equal(thirty.frameIntervalMs, Math.round(1000 / 30));
  assert.ok(Math.abs(thirty.frameIntervalMs - 1000 / 30) <= 0.5);

  for (const overrides of [
    { hidden: true },
    { visible: false },
    { reducedMotion: true },
    { nowMs: 120000, lastActivityMs: 0 },
  ]) {
    const plan = planAppRender(makeInput(overrides));
    assert.equal(plan.fps, 0);
    assert.equal(plan.frameIntervalMs, null);
    assert.equal(plan.shouldAnimate, false);
    assertCoherent(plan);
  }
});

test("the idle companion schedules its settle instant and stops right after it", () => {
  const cases = [
    [{ nowMs: 1000, lastActivityMs: 1000 }, 1000 + IDLE_SETTLE_MS],
    [{ nowMs: 30000, lastActivityMs: 0 }, 60000],
    [{ nowMs: IDLE_SETTLE_MS - 1, lastActivityMs: 0 }, IDLE_SETTLE_MS],
    [{ nowMs: 1234, lastActivityMs: null }, 1234 + IDLE_SETTLE_MS],
    [{ nowMs: 1000, lastActivityMs: 5000 }, 1000 + IDLE_SETTLE_MS],
  ];

  for (const [overrides, settleAtMs] of cases) {
    const plan = planAppRender(makeInput(overrides));
    assert.equal(plan.mode, "idle_companion");
    assert.equal(plan.fps, 30);
    assert.equal(plan.reason, "idle_companion");
    assert.equal(plan.settleAtMs, settleAtMs);
    assert.ok(plan.settleAtMs > overrides.nowMs);
    assert.equal(plan.shouldAnimate, true);
    assertCoherent(plan);
  }

  for (const overrides of [
    { nowMs: IDLE_SETTLE_MS, lastActivityMs: 0 },
    { nowMs: Number.MAX_SAFE_INTEGER, lastActivityMs: 0 },
    { nowMs: IDLE_SETTLE_MS + 1, lastActivityMs: 0 },
  ]) {
    const plan = planAppRender(makeInput(overrides));
    assert.equal(plan.mode, "idle_companion");
    assert.equal(plan.fps, 0);
    assert.equal(plan.reason, "idle_settled");
    assert.equal(plan.settleAtMs, null);
    assert.equal(plan.frameIntervalMs, null);
    assert.equal(plan.shouldAnimate, false);
  }

  for (const overrides of [
    { timerStatus: "running", timerPhase: "focus" },
    { timerStatus: "running", timerPhase: "short_break" },
    { timerStatus: "running", timerPhase: "long_break" },
  ]) {
    const plan = planAppRender(makeInput({ ...overrides, nowMs: 30000, lastActivityMs: 0 }));
    assert.equal(plan.settleAtMs, null, JSON.stringify(overrides));
    assertCoherent(plan);
  }

  const pausedFocus = planAppRender(
    makeInput({ timerStatus: "paused", nowMs: 30000, lastActivityMs: 0 }),
  );
  assert.equal(pausedFocus.mode, "idle_companion");
  assert.equal(pausedFocus.settleAtMs, 60000);
});

test("interacting never settles and runs at 60fps ahead of every settled or settled-soon idle plan", () => {
  for (const overrides of [
    { nowMs: 1000, lastActivityMs: 1000 },
    { nowMs: IDLE_SETTLE_MS - 1, lastActivityMs: 0 },
    { nowMs: IDLE_SETTLE_MS, lastActivityMs: 0 },
    { nowMs: IDLE_SETTLE_MS * 3, lastActivityMs: 0 },
    { timerStatus: "running", timerPhase: "focus", nowMs: IDLE_SETTLE_MS, lastActivityMs: 0 },
    { timerStatus: "running", timerPhase: "long_break", nowMs: 90000, lastActivityMs: 0 },
  ]) {
    const plan = planAppRender(makeInput({ ...overrides, interacting: true }));
    assertCoherent(plan);
    assert.equal(plan.reason, "dragging");
    assert.equal(plan.fps, 60);
    assert.equal(plan.settleAtMs, null, "interacting must not schedule a settle");
    assert.equal(plan.shouldAnimate, true);
  }
  assert.equal(
    planAppRender(makeInput({ interacting: true, hidden: true })).settleAtMs,
    null,
  );
  assert.equal(
    planAppRender(makeInput({ interacting: true, visible: false })).settleAtMs,
    null,
  );
});

test("reducedMotion downgrades the frame rate and never animates continuously", () => {
  for (const timerStatus of STATUSES) {
    for (const timerPhase of PHASES) {
      for (const interacting of [false, true]) {
        const plan = planAppRender(
          makeInput({ reducedMotion: true, timerStatus, timerPhase, interacting }),
        );
        assertCoherent(plan);
        assert.equal(plan.reason, "reduced_motion");
        assert.ok(plan.fps <= 30, `reduced motion must not exceed 30fps, got ${plan.fps}`);
        assert.equal(plan.fps, 0);
        assert.equal(plan.frameIntervalMs, null);
        assert.equal(plan.settleAtMs, null);
        assert.equal(plan.shouldAnimate, false);
        assert.equal(plan.mode, expectedMode({ hidden: false, timerStatus, timerPhase }));
      }
    }
  }
  assert.equal(planAppRender(makeInput()).fps, 30);
  assert.equal(planAppRender(makeInput({ interacting: true })).fps, 60);
});

test("mode labels agree with decideCompanion for every timer state", () => {
  for (const timerStatus of STATUSES) {
    for (const timerPhase of PHASES) {
      const timer = { status: timerStatus, phase: timerPhase };
      assert.equal(
        planAppRender(makeInput({ timerStatus, timerPhase })).mode,
        decideCompanion({ timer }).mode,
        `${timerStatus}/${timerPhase}`,
      );
      assert.equal(
        planAppRender(makeInput({ timerStatus, timerPhase, interacting: true, reducedMotion: true })).mode,
        decideCompanion({ timer }).mode,
      );
    }
  }
});

test("the full signal matrix matches renderScheduler.planRender and stays coherent", () => {
  const idleSamples = [
    { nowMs: 1000, lastActivityMs: 1000 },
    { nowMs: 60000, lastActivityMs: 0 },
    { nowMs: 1000, lastActivityMs: null },
  ];

  for (const visible of [false, true]) {
    for (const hidden of [false, true]) {
      for (const timerStatus of STATUSES) {
        for (const timerPhase of PHASES) {
          for (const interacting of [false, true]) {
            for (const reducedMotion of [false, true]) {
              for (const idleSample of idleSamples) {
                const input = makeInput({
                  visible,
                  hidden,
                  timerStatus,
                  timerPhase,
                  interacting,
                  reducedMotion,
                  ...idleSample,
                });
                const plan = planAppRender(input);
                const decision = expectedSchedule(input);
                assertCoherent(plan);
                assert.equal(plan.fps, decision.fps);
                assert.equal(plan.reason, decision.reason);
                assert.equal(plan.shouldAnimate, decision.runLoop);
                assert.equal(
                  plan.frameIntervalMs,
                  decision.fps > 0 ? decision.nextFrameDelayMs : null,
                );

                if (!visible) assert.equal(plan.fps, 0, "invisible windows request no frames");
                if (hidden) {
                  assert.equal(plan.mode, "hidden");
                  assert.equal(plan.fps, 0);
                }
                if (visible && !hidden && reducedMotion) {
                  assert.equal(plan.reason, "reduced_motion");
                }
                if (visible && !hidden && !reducedMotion && interacting) {
                  assert.equal(plan.reason, "dragging");
                  assert.equal(plan.fps, 60);
                }
                if (visible && !hidden && !reducedMotion && !interacting) {
                  const idleMs = expectedIdleMs(idleSample);
                  const mode = expectedMode({ hidden, timerStatus, timerPhase });
                  if (mode === "idle_companion" && idleMs >= IDLE_SETTLE_MS) {
                    assert.equal(plan.reason, "idle_settled");
                  } else {
                    assert.equal(plan.fps, 30);
                  }
                }
                if (plan.settleAtMs !== null) {
                  assert.equal(plan.mode, "idle_companion");
                  assert.equal(plan.fps, 30);
                  assert.equal(interacting, false);
                }
              }
            }
          }
        }
      }
    }
  }
});

test("malformed or missing input fails closed without throwing", () => {
  const invalidInputs = [
    null,
    undefined,
    42,
    "not an input",
    [],
    () => {},
    makeInput({ visible: "yes" }),
    makeInput({ visible: null }),
    makeInput({ hidden: 1 }),
    makeInput({ interacting: "yes" }),
    makeInput({ reducedMotion: null }),
    makeInput({ nowMs: Number.NaN }),
    makeInput({ nowMs: Number.POSITIVE_INFINITY }),
    makeInput({ nowMs: Number.NEGATIVE_INFINITY }),
    makeInput({ nowMs: "1000" }),
    makeInput({ nowMs: null }),
    makeInput({ lastActivityMs: Number.NaN }),
    makeInput({ lastActivityMs: Number.POSITIVE_INFINITY }),
    makeInput({ lastActivityMs: "1000" }),
    makeInput({ lastActivityMs: {} }),
    makeInput({ lastActivityMs: [] }),
    makeInput({ timerStatus: "sleeping" }),
    makeInput({ timerStatus: null }),
    makeInput({ timerPhase: "rest" }),
    makeInput({ timerPhase: undefined, timerStatus: "napping" }),
  ];

  for (const input of invalidInputs) {
    let plan;
    assert.doesNotThrow(() => {
      plan = planAppRender(input);
    });
    assertInvalid(plan);
    assertCoherent(plan);
  }
});

test("omitted fields fall back to safe defaults instead of throwing", () => {
  const empty = planAppRender({});
  assertCoherent(empty);
  assert.equal(empty.mode, "idle_companion");
  assert.equal(empty.reason, "not_visible");
  assert.equal(empty.fps, 0);
  assert.equal(empty.settleAtMs, null);

  const visibleOnly = planAppRender({ visible: true });
  assertCoherent(visibleOnly);
  assert.equal(visibleOnly.mode, "idle_companion");
  assert.equal(visibleOnly.fps, 30);
  assert.equal(visibleOnly.reason, "idle_companion");
  assert.equal(visibleOnly.settleAtMs, IDLE_SETTLE_MS);

  const noActivityYet = planAppRender(makeInput({ lastActivityMs: undefined }));
  assert.equal(noActivityYet.fps, 30);
  assert.equal(noActivityYet.settleAtMs, 1000 + IDLE_SETTLE_MS);

  const noClock = planAppRender(makeInput({ nowMs: undefined, lastActivityMs: 5000 }));
  assert.equal(noClock.fps, 30);
  assert.equal(noClock.settleAtMs, IDLE_SETTLE_MS);
});

test("unknown extra fields are ignored so callers can spread larger state objects", () => {
  const spread = { ...makeInput(), mode: "hidden", idleMs: 999999, screenLocked: true };
  const plan = planAppRender(spread);
  assertCoherent(plan);
  assert.equal(plan.mode, "idle_companion");
  assert.equal(plan.fps, 30);
  assert.equal(plan.reason, "idle_companion");
});

test("planning is deterministic and never mutates the input", () => {
  const samples = [
    makeInput(),
    makeInput({ timerStatus: "running", timerPhase: "focus" }),
    makeInput({ timerStatus: "running", timerPhase: "short_break" }),
    makeInput({ hidden: true, timerStatus: "running" }),
    makeInput({ interacting: true, nowMs: IDLE_SETTLE_MS, lastActivityMs: 0 }),
    makeInput({ reducedMotion: true }),
    makeInput({ visible: false }),
  ];

  for (const sample of samples) {
    const snapshot = structuredClone(sample);
    Object.freeze(sample);
    const first = planAppRender(sample);
    const second = planAppRender(sample);
    assert.deepEqual(second, first);
    assert.deepEqual(sample, snapshot);
  }

  const frozenInvalid = Object.freeze({ visible: "yes", nowMs: Number.NaN });
  assert.doesNotThrow(() => planAppRender(frozenInvalid));
  assertInvalid(planAppRender(frozenInvalid));
});

test("describeRenderPlan flattens mode, fps and interval for logs", () => {
  const plans = [
    planAppRender(makeInput()),
    planAppRender(makeInput({ interacting: true })),
    planAppRender(makeInput({ hidden: true })),
    planAppRender(makeInput({ timerStatus: "running", timerPhase: "long_break" })),
    planAppRender(makeInput()),
  ];

  for (const plan of plans) {
    const summary = describeRenderPlan(plan);
    assert.deepEqual(summary, {
      mode: plan.mode,
      fps: plan.fps,
      intervalMs: plan.frameIntervalMs,
    });
    assert.equal(summary.intervalMs === null, summary.fps === 0);
    assert.deepEqual(describeRenderPlan(plan), summary);
  }

  const halted = planAppRender(makeInput({ hidden: true }));
  assert.deepEqual(describeRenderPlan(halted), { mode: "hidden", fps: 0, intervalMs: null });
  assert.deepEqual(describeRenderPlan(planAppRender(makeInput())), {
    mode: "idle_companion",
    fps: 30,
    intervalMs: 33,
  });

  for (const garbage of [null, undefined, 0, "plan", []]) {
    assert.doesNotThrow(() => describeRenderPlan(garbage));
    assert.deepEqual(describeRenderPlan(garbage), { mode: "hidden", fps: 0, intervalMs: null });
  }
});

test("the source stays pure: it only imports renderScheduler and reads no clock, DOM or globals", async () => {
  const source = await readFile(new URL("../src/renderPlan.ts", import.meta.url), "utf8");

  const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
  assert.equal(imports.length, 2);
  for (const specifier of imports) assert.equal(specifier, "./renderScheduler.ts");
  assert.match(source, /planRender\(/);
  assert.match(source, /IDLE_SETTLE_MS/);

  for (const forbidden of [
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "setTimeout",
    "setInterval",
    "Date.now",
    "new Date",
    "performance.now",
    "localStorage",
    "sessionStorage",
    "document.",
    "window.",
    "fetch(",
    "Math.random",
    "globalThis",
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "no user-facing copy in this module");
});
