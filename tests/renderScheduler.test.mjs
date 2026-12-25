import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  IDLE_SETTLE_MS,
  MAX_FPS,
  SPARSE_WAKE_INTERVAL_MS,
  THROTTLED_FPS,
  planRender,
} from "../src/renderScheduler.ts";

const MODES = ["silent_focus", "idle_companion", "rest_interactive"];

function makeInput(overrides = {}) {
  return {
    visible: true,
    fullscreen: false,
    screenLocked: false,
    mode: "idle_companion",
    idleMs: 0,
    dragging: false,
    reducedMotion: false,
    throttled: false,
    ...overrides,
  };
}

function assertStopped(plan, reason) {
  assert.deepEqual(plan, {
    runLoop: false,
    fps: 0,
    nextFrameDelayMs: null,
    allowPhysics: false,
    allowGaze: false,
    reason,
  });
}

function assertRunning(plan, fps, allowPhysics, allowGaze, reason) {
  assert.equal(plan.runLoop, true);
  assert.equal(plan.fps, fps);
  assert.equal(plan.nextFrameDelayMs, Math.round(1000 / fps));
  assert.equal(plan.allowPhysics, allowPhysics);
  assert.equal(plan.allowGaze, allowGaze);
  assert.equal(plan.reason, reason);
}

function assertIdleSettled(plan) {
  assert.deepEqual(plan, {
    runLoop: false,
    fps: 0,
    nextFrameDelayMs: SPARSE_WAKE_INTERVAL_MS,
    allowPhysics: false,
    allowGaze: false,
    reason: "idle_settled",
  });
}

test("exports the tunable idle, sparse-wake and frame-rate constants", () => {
  assert.ok(Number.isInteger(IDLE_SETTLE_MS) && IDLE_SETTLE_MS > 0);
  assert.ok(Number.isInteger(SPARSE_WAKE_INTERVAL_MS));
  assert.ok(SPARSE_WAKE_INTERVAL_MS >= 4000 && SPARSE_WAKE_INTERVAL_MS <= 8000);
  assert.equal(MAX_FPS, 60);
  assert.equal(THROTTLED_FPS, 30);
});

test("idle_companion loops at 30fps with physics and gaze while activity is recent", () => {
  for (const idleMs of [0, 1, 2500, IDLE_SETTLE_MS - 1]) {
    assertRunning(planRender(makeInput({ idleMs })), 30, true, true, "idle_companion");
  }
});

test("idle_companion settles at exactly IDLE_SETTLE_MS and stays settled above it", () => {
  for (const idleMs of [
    IDLE_SETTLE_MS,
    IDLE_SETTLE_MS + 1,
    IDLE_SETTLE_MS * 2,
    Number.MAX_SAFE_INTEGER,
  ]) {
    const plan = planRender(makeInput({ idleMs }));
    assertIdleSettled(plan);
    assert.ok(Number.isFinite(plan.nextFrameDelayMs));
    assert.ok(plan.nextFrameDelayMs > 0);
  }
});

test("a new recent-activity reading restarts the loop after idle settle", () => {
  assertIdleSettled(planRender(makeInput({ idleMs: IDLE_SETTLE_MS })));
  assertRunning(planRender(makeInput({ idleMs: IDLE_SETTLE_MS - 1 })), 30, true, true, "idle_companion");
  assertIdleSettled(planRender(makeInput({ idleMs: IDLE_SETTLE_MS })));
  assertRunning(planRender(makeInput({ idleMs: 0 })), 30, true, true, "idle_companion");
});

test("visible=false is a hard stop and outranks dragging and rest", () => {
  assertStopped(
    planRender(makeInput({ visible: false, dragging: true, mode: "rest_interactive" })),
    "not_visible",
  );
});

test("fullscreen=true is a hard stop and outranks dragging and focus", () => {
  assertStopped(
    planRender(makeInput({ fullscreen: true, dragging: true, mode: "silent_focus" })),
    "fullscreen",
  );
});

test("screenLocked=true is a hard stop and outranks dragging", () => {
  assertStopped(
    planRender(makeInput({ screenLocked: true, dragging: true, mode: "silent_focus" })),
    "screen_locked",
  );
});

test("mode=hidden is a hard stop and outranks dragging", () => {
  assertStopped(
    planRender(makeInput({ mode: "hidden", dragging: true, idleMs: 0 })),
    "mode_hidden",
  );
});

test("hard stops use a fixed order and override all lower-priority signals", () => {
  const stack = {
    visible: false,
    fullscreen: true,
    screenLocked: true,
    mode: "hidden",
    idleMs: 0,
    dragging: true,
    reducedMotion: true,
    throttled: true,
  };

  assertStopped(planRender(makeInput(stack)), "not_visible");
  assertStopped(planRender(makeInput({ ...stack, visible: true })), "fullscreen");
  assertStopped(
    planRender(makeInput({ ...stack, visible: true, fullscreen: false })),
    "screen_locked",
  );
  assertStopped(
    planRender(makeInput({ ...stack, visible: true, fullscreen: false, screenLocked: false })),
    "mode_hidden",
  );
  assertStopped(planRender(makeInput({ ...stack, idleMs: NaN })), "invalid_input");
});

test("negative and non-finite idleMs values fail closed as invalid input", () => {
  for (const idleMs of [NaN, Infinity, -Infinity, -1, -0.001]) {
    assertStopped(planRender(makeInput({ idleMs })), "invalid_input");
  }
});

test("non-numeric idleMs, unknown modes and malformed inputs fail closed", () => {
  for (const idleMs of ["1000", null, undefined, {}, []]) {
    assertStopped(planRender(makeInput({ idleMs })), "invalid_input");
  }
  for (const mode of ["", "sleeping", "idle", null, undefined, 0]) {
    assertStopped(planRender(makeInput({ mode })), "invalid_input");
  }
  for (const input of [null, undefined, "not an input", 1, []]) {
    assertStopped(planRender(input), "invalid_input");
  }
  assertStopped(planRender({}), "invalid_input");
  assertStopped(planRender(makeInput({ visible: "yes" })), "invalid_input");
  assertStopped(planRender(makeInput({ dragging: 1 })), "invalid_input");
});

test("reducedMotion stops continuous rendering ahead of throttling, dragging and every mode", () => {
  for (const mode of MODES) {
    assertStopped(
      planRender(
        makeInput({
          mode,
          reducedMotion: true,
          throttled: true,
          dragging: true,
          idleMs: 0,
        }),
      ),
      "reduced_motion",
    );
  }
  assertStopped(
    planRender(makeInput({ reducedMotion: true, idleMs: IDLE_SETTLE_MS })),
    "reduced_motion",
  );
  assertRunning(
    planRender(makeInput({ reducedMotion: false, dragging: true })),
    MAX_FPS,
    true,
    true,
    "dragging",
  );
});

test("throttled caps the loop at 30fps with physics and gaze off ahead of dragging and modes", () => {
  for (const overrides of [
    { dragging: true },
    { mode: "rest_interactive" },
    { mode: "silent_focus" },
    { mode: "idle_companion", idleMs: IDLE_SETTLE_MS },
  ]) {
    assertRunning(
      planRender(makeInput({ throttled: true, ...overrides })),
      THROTTLED_FPS,
      false,
      false,
      "throttled",
    );
  }
});

test("visible dragging runs at 60fps with physics and gaze ahead of rest, focus and idle settle", () => {
  for (const overrides of [
    { mode: "rest_interactive" },
    { mode: "silent_focus" },
    { mode: "idle_companion", idleMs: IDLE_SETTLE_MS },
  ]) {
    assertRunning(
      planRender(makeInput({ dragging: true, ...overrides })),
      MAX_FPS,
      true,
      true,
      "dragging",
    );
  }
});

test("drag start and end move cleanly between 60fps and the underlying idle plan", () => {
  const idleAtThreshold = makeInput({ idleMs: IDLE_SETTLE_MS });

  assertIdleSettled(planRender(idleAtThreshold));
  assertRunning(
    planRender({ ...idleAtThreshold, dragging: true }),
    MAX_FPS,
    true,
    true,
    "dragging",
  );
  assertIdleSettled(planRender(idleAtThreshold));
  assertRunning(
    planRender({ ...idleAtThreshold, idleMs: 0 }),
    30,
    true,
    true,
    "idle_companion",
  );
});

test("rest and silent focus run at 30fps with physics and gaze regardless of idle time", () => {
  for (const mode of ["rest_interactive", "silent_focus"]) {
    for (const idleMs of [0, IDLE_SETTLE_MS - 1, IDLE_SETTLE_MS, IDLE_SETTLE_MS * 2]) {
      assertRunning(planRender(makeInput({ mode, idleMs })), 30, true, true, mode);
    }
  }
});

test("the full priority chain resolves mixed signals deterministically", () => {
  const mixed = {
    visible: true,
    fullscreen: false,
    screenLocked: false,
    mode: "rest_interactive",
    idleMs: IDLE_SETTLE_MS,
    dragging: true,
    reducedMotion: true,
    throttled: true,
  };

  assertStopped(planRender(makeInput(mixed)), "reduced_motion");
  assertRunning(
    planRender(makeInput({ ...mixed, reducedMotion: false })),
    THROTTLED_FPS,
    false,
    false,
    "throttled",
  );
  assertRunning(
    planRender(makeInput({ ...mixed, reducedMotion: false, throttled: false })),
    MAX_FPS,
    true,
    true,
    "dragging",
  );
  assertRunning(
    planRender(makeInput({ ...mixed, reducedMotion: false, throttled: false, dragging: false })),
    30,
    true,
    true,
    "rest_interactive",
  );
  assertRunning(
    planRender(
      makeInput({
        ...mixed,
        reducedMotion: false,
        throttled: false,
        dragging: false,
        mode: "silent_focus",
      }),
    ),
    30,
    true,
    true,
    "silent_focus",
  );
  assertIdleSettled(
    planRender(
      makeInput({
        ...mixed,
        reducedMotion: false,
        throttled: false,
        dragging: false,
        mode: "idle_companion",
      }),
    ),
  );
  assertRunning(
    planRender(
      makeInput({
        ...mixed,
        reducedMotion: false,
        throttled: false,
        dragging: false,
        mode: "idle_companion",
        idleMs: 0,
      }),
    ),
    30,
    true,
    true,
    "idle_companion",
  );
});

test("a full transition sequence follows the expected plans without sticky state", () => {
  const sequence = [
    [makeInput({ idleMs: 0 }), "idle_companion", true, 30],
    [makeInput({ idleMs: IDLE_SETTLE_MS - 1 }), "idle_companion", true, 30],
    [makeInput({ idleMs: IDLE_SETTLE_MS }), "idle_settled", false, 0],
    [makeInput({ idleMs: 0 }), "idle_companion", true, 30],
    [makeInput({ visible: false }), "not_visible", false, 0],
    [makeInput({ idleMs: 0 }), "idle_companion", true, 30],
    [makeInput({ fullscreen: true }), "fullscreen", false, 0],
    [makeInput({ idleMs: 0 }), "idle_companion", true, 30],
    [makeInput({ dragging: true }), "dragging", true, 60],
    [makeInput({ dragging: false }), "idle_companion", true, 30],
    [makeInput({ reducedMotion: true }), "reduced_motion", false, 0],
    [makeInput({ reducedMotion: false }), "idle_companion", true, 30],
    [makeInput({ throttled: true }), "throttled", true, 30],
    [makeInput({ throttled: false }), "idle_companion", true, 30],
    [makeInput({ mode: "silent_focus" }), "silent_focus", true, 30],
    [makeInput({ mode: "rest_interactive" }), "rest_interactive", true, 30],
    [makeInput({ mode: "idle_companion", idleMs: IDLE_SETTLE_MS }), "idle_settled", false, 0],
    [makeInput({ mode: "idle_companion", idleMs: 0 }), "idle_companion", true, 30],
  ];
  const expected = sequence.map(([, reason, runLoop, fps]) => ({ reason, runLoop, fps }));
  const observe = () =>
    sequence.map(([input]) => {
      const plan = planRender(input);
      return { reason: plan.reason, runLoop: plan.runLoop, fps: plan.fps };
    });

  assert.deepEqual(observe(), expected);
  assert.deepEqual(observe(), expected);
});

test("repeated calls are deterministic and never mutate their input", () => {
  const samples = [
    makeInput(),
    makeInput({ mode: "silent_focus", idleMs: IDLE_SETTLE_MS - 1 }),
    makeInput({ dragging: true, mode: "rest_interactive" }),
    makeInput({ idleMs: IDLE_SETTLE_MS }),
    makeInput({ reducedMotion: true }),
    makeInput({ throttled: true }),
    makeInput({ visible: false, fullscreen: true, screenLocked: true, mode: "hidden" }),
  ];

  for (const sample of samples) {
    const snapshot = structuredClone(sample);
    Object.freeze(sample);
    const first = planRender(sample);
    const second = planRender(sample);
    assert.deepEqual(second, first);
    assert.deepEqual(sample, snapshot);
  }
});

test("every valid signal combination returns a coherent plan with only the six decision fields", () => {
  const keys = ["allowGaze", "allowPhysics", "fps", "nextFrameDelayMs", "reason", "runLoop"];
  const allModes = ["silent_focus", "idle_companion", "rest_interactive", "hidden"];
  const idles = [0, IDLE_SETTLE_MS - 1, IDLE_SETTLE_MS];

  for (const visible of [false, true]) {
    for (const fullscreen of [false, true]) {
      for (const screenLocked of [false, true]) {
        for (const mode of allModes) {
          for (const idleMs of idles) {
            for (const dragging of [false, true]) {
              for (const reducedMotion of [false, true]) {
                for (const throttled of [false, true]) {
                  const plan = planRender(
                    makeInput({
                      visible,
                      fullscreen,
                      screenLocked,
                      mode,
                      idleMs,
                      dragging,
                      reducedMotion,
                      throttled,
                    }),
                  );

                  assert.ok([0, 30, 60].includes(plan.fps));
                  assert.equal(plan.runLoop, plan.fps > 0);
                  assert.match(plan.reason, /^[a-z_]+$/);
                  assert.deepEqual(Object.keys(plan).sort(), keys);

                  if (plan.runLoop) {
                    assert.equal(plan.nextFrameDelayMs, Math.round(1000 / plan.fps));
                  } else if (plan.reason === "idle_settled") {
                    assert.equal(plan.nextFrameDelayMs, SPARSE_WAKE_INTERVAL_MS);
                    assert.ok(plan.nextFrameDelayMs > 0);
                  } else {
                    assert.equal(plan.nextFrameDelayMs, null);
                  }

                  if (!plan.runLoop) {
                    assert.equal(plan.allowPhysics, false);
                    assert.equal(plan.allowGaze, false);
                  }
                }
              }
            }
          }
        }
      }
    }
  }
});

test("the source is pure: no imports, clock, timers, DOM, storage or user-facing copy", async () => {
  const source = await readFile(new URL("../src/renderScheduler.ts", import.meta.url), "utf8");

  assert.equal(/^\s*import\b/m.test(source), false);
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
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "user-facing copy must stay outside this module");
});
