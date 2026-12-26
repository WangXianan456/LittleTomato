import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GROWTH_STAGES, STAGE_THRESHOLDS, createInitialGrowthState, stageForGrowth } from "../src/growth.ts";
import { celebrationUiLines, growthUiLines } from "../src/lines.ts";
import { celebrationForFirstFocus, celebrationForStageUp } from "../src/celebrationMoments.ts";

const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;
const CELEBRATION_KEYS = ["body", "kind", "stage", "title"];

/** A valid growth snapshot with only the fields this module reads called out. */
function stateWith({ growth = 0, focusCompleted = 0, energy = 60, stage } = {}) {
  return {
    ...createInitialGrowthState(),
    growth,
    energy,
    stage: stage ?? stageForGrowth(growth),
    focusCompleted,
  };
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

/** Source with comments removed: only user-visible literals should remain. */
function sourceWithoutComments(file) {
  return readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

/** Assert a returned celebration is complete and uses only registered copy. */
function assertCelebration(result, { kind, stage, body }) {
  assert.ok(result, `expected a ${kind} celebration for ${stage}`);
  assert.deepEqual(Object.keys(result).sort(), [...CELEBRATION_KEYS].sort());
  assert.equal(result.kind, kind);
  assert.equal(result.stage, stage);
  assert.equal(result.title, growthUiLines.stages[stage]);
  assert.equal(result.body, body);
  assert.equal(typeof result.title, "string");
  assert.equal(typeof result.body, "string");
  assert.ok(result.title.length > 0 && result.body.length > 0);
}

test("sprout is never announced as a stage up, with or without history", () => {
  for (const previous of [null, stateWith({ growth: 0 }), stateWith({ growth: 1 })]) {
    for (const growth of [0, 1, 5, STAGE_THRESHOLDS.leaf - 1]) {
      assert.equal(celebrationForStageUp(previous, stateWith({ growth })), null, `previous=${JSON.stringify(previous)} growth=${growth}`);
    }
  }
  // A brand-new archive is not a history, so even reaching fruit cannot be an "upgrade".
  assert.equal(celebrationForStageUp(null, stateWith({ growth: STAGE_THRESHOLDS.fruit })), null);
  // sprout has no registered body, and there is no hardcoded fallback.
  assert.equal(Object.hasOwn(celebrationUiLines.stageUpBodies, "sprout"), false);
});

test("each threshold triggers exactly at the boundary and never one value before it", () => {
  for (let index = 1; index < GROWTH_STAGES.length; index += 1) {
    const stage = GROWTH_STAGES[index];
    const previousStage = GROWTH_STAGES[index - 1];
    const threshold = STAGE_THRESHOLDS[stage];
    const before = threshold - 1;
    const previous = stateWith({ growth: before });
    assert.equal(stageForGrowth(before), previousStage, `previous state must sit in ${previousStage}`);

    assert.equal(celebrationForStageUp(stateWith({ growth: before }), stateWith({ growth: before })), null, `no change at ${stage}`);
    assertCelebration(celebrationForStageUp(previous, stateWith({ growth: threshold })), {
      kind: "stage_up",
      stage,
      body: celebrationUiLines.stageUpBodies[stage],
    });
  }

  // Staying in leaf after a small gain is not a celebration.
  assert.equal(celebrationForStageUp(stateWith({ growth: STAGE_THRESHOLDS.leaf }), stateWith({ growth: STAGE_THRESHOLDS.leaf + 1 })), null);
});

test("crossing two stages in one completion reports the highest reached stage", () => {
  // leaf -> fruit in one jump (240 is fruit's threshold).
  assertCelebration(celebrationForStageUp(stateWith({ growth: STAGE_THRESHOLDS.leaf }), stateWith({ growth: STAGE_THRESHOLDS.fruit })), {
    kind: "stage_up",
    stage: "fruit",
    body: celebrationUiLines.stageUpBodies.fruit,
  });
  // sprout -> flower in one jump.
  assertCelebration(celebrationForStageUp(stateWith({ growth: STAGE_THRESHOLDS.sprout }), stateWith({ growth: STAGE_THRESHOLDS.flower })), {
    kind: "stage_up",
    stage: "flower",
    body: celebrationUiLines.stageUpBodies.flower,
  });
  // fruit stays fruit; there is nothing above it to celebrate.
  assert.equal(celebrationForStageUp(stateWith({ growth: 5000 }), stateWith({ growth: 9999 })), null);
});

test("a null previous state means no history and triggers neither celebration", () => {
  assert.equal(celebrationForStageUp(null, stateWith({ growth: STAGE_THRESHOLDS.fruit })), null);
  assert.equal(celebrationForFirstFocus(null, stateWith({ growth: 25, focusCompleted: 1 })), null);
  assert.equal(celebrationForFirstFocus(null, stateWith({ growth: STAGE_THRESHOLDS.leaf, focusCompleted: 2 })), null);
});

test("first focus fires on the 0 -> 1 boundary and nowhere else", () => {
  const first = celebrationForFirstFocus(stateWith({ growth: 0, focusCompleted: 0 }), stateWith({ growth: 25, focusCompleted: 1 }));
  assertCelebration(first, {
    kind: "first_focus",
    stage: "sprout",
    body: celebrationUiLines.firstFocus,
  });

  // Already had a completed focus: 1 -> 2 or 1 -> 1 is not the first one.
  assert.equal(celebrationForFirstFocus(stateWith({ growth: 25, focusCompleted: 1 }), stateWith({ growth: 50, focusCompleted: 2 })), null);
  assert.equal(celebrationForFirstFocus(stateWith({ growth: 25, focusCompleted: 1 }), stateWith({ growth: 25, focusCompleted: 1 })), null);
  // Nothing completed yet.
  assert.equal(celebrationForFirstFocus(stateWith({ growth: 0, focusCompleted: 0 }), stateWith({ growth: 0, focusCompleted: 0 })), null);
  // A single jump from 0 to 2 still contains the first completion.
  assertCelebration(celebrationForFirstFocus(stateWith({ growth: 0, focusCompleted: 0 }), stateWith({ growth: 50, focusCompleted: 2 })), {
    kind: "first_focus",
    stage: "leaf",
    body: celebrationUiLines.firstFocus,
  });
});

test("the celebration title always follows the stage reached at trigger time", () => {
  const first = celebrationForFirstFocus(stateWith({ growth: STAGE_THRESHOLDS.leaf - 1, focusCompleted: 0 }), stateWith({ growth: STAGE_THRESHOLDS.flower, focusCompleted: 1 }));
  assertCelebration(first, { kind: "first_focus", stage: "flower", body: celebrationUiLines.firstFocus });
  assert.equal(first.title, growthUiLines.stages.flower);

  for (const stage of ["leaf", "flower", "fruit"]) {
    const result = celebrationForStageUp(stateWith({ growth: STAGE_THRESHOLDS[stage] - 1 }), stateWith({ growth: STAGE_THRESHOLDS[stage] }));
    assert.equal(result.kind, "stage_up");
    assert.equal(result.stage, stage);
    assert.equal(result.body, celebrationUiLines.stageUpBodies[stage]);
    assert.equal(result.title, growthUiLines.stages[stage]);
  }
});

test("the stage field on the inputs is ignored: only growth decides upgrades", () => {
  // A corrupted snapshot claiming fruit while its growth is still sprout must not
  // block a leaf upgrade, because stage is derived from growth.
  assertCelebration(celebrationForStageUp(stateWith({ growth: STAGE_THRESHOLDS.leaf - 1, stage: "fruit" }), stateWith({ growth: STAGE_THRESHOLDS.leaf })), {
    kind: "stage_up",
    stage: "leaf",
    body: celebrationUiLines.stageUpBodies.leaf,
  });
  // A corrupted snapshot claiming sprout while growth is already flower must not
  // invent an upgrade.
  const flower = stateWith({ growth: STAGE_THRESHOLDS.flower });
  assert.equal(celebrationForStageUp({ ...flower, stage: "sprout" }, stateWith({ growth: STAGE_THRESHOLDS.flower + 1 })), null);
  // The next snapshot's stale stage never changes the reported stage either.
  const next = stateWith({ growth: STAGE_THRESHOLDS.fruit, stage: "sprout" });
  assert.equal(celebrationForStageUp(stateWith({ growth: STAGE_THRESHOLDS.flower }), next).stage, "fruit");
  // Growth never regresses, so a lower next stage is not an "upgrade".
  assert.equal(celebrationForStageUp(stateWith({ growth: STAGE_THRESHOLDS.flower }), stateWith({ growth: STAGE_THRESHOLDS.leaf })), null);
});

test("corrupt or missing input returns null instead of throwing", () => {
  const corrupt = [
    null,
    undefined,
    0,
    1,
    "",
    "state",
    [],
    [1, 2],
    {},
    { growth: Number.NaN },
    { growth: Number.POSITIVE_INFINITY },
    { growth: Number.NEGATIVE_INFINITY },
    { growth: -1 },
    { growth: "30", focusCompleted: 1 },
    { growth: 30, focusCompleted: Number.NaN },
    { growth: 30, focusCompleted: 1.5 },
    { growth: 30, focusCompleted: -1 },
    { growth: 30, focusCompleted: undefined },
    { growth: 30, focusCompleted: 0 },
  ];

  const check = result => {
    if (result === null) return;
    assert.ok(CELEBRATION_KEYS.every(key => key in result));
    assert.ok(result.kind === "stage_up" || result.kind === "first_focus");
    assert.ok(GROWTH_STAGES.includes(result.stage));
    assert.equal(result.title, growthUiLines.stages[result.stage]);
    assert.equal(result.body, result.kind === "stage_up" ? celebrationUiLines.stageUpBodies[result.stage] : celebrationUiLines.firstFocus);
  };

  for (const previous of corrupt) {
    for (const next of corrupt) {
      let stageUp;
      let firstFocus;
      assert.doesNotThrow(() => { stageUp = celebrationForStageUp(previous, next); }, `stageUp previous=${JSON.stringify(previous)} next=${JSON.stringify(next)}`);
      assert.doesNotThrow(() => { firstFocus = celebrationForFirstFocus(previous, next); }, `firstFocus previous=${JSON.stringify(previous)} next=${JSON.stringify(next)}`);
      assert.equal(stageUp, null, `corrupt input must not produce a stage up: ${JSON.stringify({ previous, next })}`);
      check(firstFocus);
    }
  }

  // NaN / infinite / negative growth is damaged data even when counts look fine.
  for (const growth of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1]) {
    assert.equal(celebrationForFirstFocus(stateWith({ growth: 0, focusCompleted: 0 }), { ...stateWith({ growth: 0, focusCompleted: 1 }), growth }), null);
  }
});

test("celebrations never mutate the input snapshots and are fresh objects", () => {
  const previous = deepFreeze(stateWith({ growth: STAGE_THRESHOLDS.leaf - 1, focusCompleted: 0 }));
  const next = deepFreeze(stateWith({ growth: STAGE_THRESHOLDS.flower, focusCompleted: 0 }));
  const before = snapshot({ previous, next });

  const firstUp = celebrationForStageUp(previous, next);
  const secondUp = celebrationForStageUp(previous, next);
  assert.deepEqual(snapshot({ previous, next }), before);
  assert.deepEqual(firstUp, secondUp);
  assert.notEqual(firstUp, secondUp, "each call returns its own object");

  const previousFirst = deepFreeze(stateWith({ growth: 0, focusCompleted: 0 }));
  const nextFirst = deepFreeze(stateWith({ growth: 25, focusCompleted: 1 }));
  const beforeFirst = snapshot({ previousFirst, nextFirst });
  const first = celebrationForFirstFocus(previousFirst, nextFirst);
  assert.deepEqual(snapshot({ previousFirst, nextFirst }), beforeFirst);
  assert.notEqual(first, previousFirst);
});

test("celebrationMoments.ts stays pure: no ambient input and no registered copy outside lines.ts", () => {
  const source = sourceWithoutComments("celebrationMoments.ts");
  for (const forbidden of [
    "Math.random",
    "Date.now",
    "performance.now",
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
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden} in celebrationMoments.ts`);
  }
  assert.match(source, /from "\.\/growth\.ts"/);
  assert.match(source, /from "\.\/lines\.ts"/);
  assert.equal(CJK.test(source), false, "celebrationMoments.ts must not hardcode user-facing copy");
});

test("Celebration.tsx is a controlled, non-focus-stealing status card", () => {
  const source = sourceWithoutComments("Celebration.tsx");
  assert.match(source, /role="status"/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /window\.setTimeout/);
  assert.match(source, /window\.clearTimeout/);
  assert.match(source, /celebrationUiLines\.close/);
  assert.match(source, /\{celebrationUiLines\.close\}/);
  assert.match(source, /\{celebration\.title\}/);
  assert.match(source, /\{celebration\.body\}/);
  assert.match(source, /is-reduced-motion/);
  assert.match(source, /\{!reducedMotion &&/, "confetti is skipped in reduced motion");
  assert.match(source, /import "\.\/celebration\.css"/);
  // The live region carries only announcement text: a status region must not contain
  // the clickable dismiss control, so the button lives outside the labelled container.
  const statusStart = source.indexOf('role="status"');
  const statusEnd = source.indexOf("</div>", statusStart);
  assert.ok(statusStart >= 0 && statusEnd > statusStart, "role=status must wrap its own container");
  const liveRegion = source.slice(statusStart, statusEnd);
  assert.ok(liveRegion.includes("{celebration.title}"), "the title is announced inside role=status");
  assert.ok(liveRegion.includes("{celebration.body}"), "the body is announced inside role=status");
  assert.equal(liveRegion.includes("<button"), false, "role=status must not contain a clickable button");
  assert.equal(source.split('role="status"').length - 1, 1, "exactly one live region");
  assert.equal(source.split('aria-live="polite"').length - 1, 1, "exactly one polite live region");
  const sectionStart = source.indexOf("<section");
  const sectionTag = source.slice(sectionStart, source.indexOf(">", sectionStart));
  assert.equal(sectionTag.includes('role="status"'), false, "the card itself must not be a live region");
  assert.equal(liveRegion.includes("celebrationUiLines.close"), false, "the close label must stay outside role=status");
  assert.ok(source.indexOf("<button", statusEnd) > statusEnd, "the close button sits after the live region");
  assert.equal(source.includes("autoFocus"), false, "an overlay must not steal focus");
  assert.equal(source.includes(".focus()"), false, "an overlay must not steal focus");
  assert.equal(source.includes("document.activeElement"), false, "an overlay must not steal focus");
  assert.equal(source.includes("@tauri-apps"), false);
  assert.equal(source.includes("invoke("), false);
  assert.equal(CJK.test(source), false, "Celebration.tsx must not hardcode user-facing copy");

  const dismiss = source.match(/CELEBRATION_AUTO_DISMISS_MS\s*=\s*(\d+)/);
  assert.ok(dismiss, "the auto-dismiss delay is an explicit constant");
  assert.equal(Number(dismiss[1]), 5000);
});

test("celebration.css places the card at the top, themes both modes and honours reduced motion", () => {
  const css = sourceWithoutComments("celebration.css");
  assert.match(css, /position: absolute/);
  assert.match(css, /top: 10px/);
  assert.equal(css.includes("bottom:"), false, "the card must not be anchored to the timer / reminder band");
  assert.match(css, /pointer-events: none/);
  assert.match(css, /animation-fill-mode: forwards/);
  assert.match(css, /#faf7f2/);
  assert.match(css, /\[data-theme="dark"\]/);
  assert.match(css, /\.reduce-motion/);
  assert.match(css, /\.celebration-status\s*\{/, "the live region keeps its own rhythm class");
  assert.match(css, /\.celebration-status[^}]*display:\s*grid/, "the live region keeps the card's grid layout");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@keyframes celebration-confetti/);
  assert.match(css, /\.celebration-confetti/);
  assert.equal(CJK.test(css), false, "celebration.css must not hardcode user-facing copy");
});
