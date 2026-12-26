import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  GROWTH_STAGES,
  INITIAL_ENERGY,
  MAX_ENERGY,
  MIN_ENERGY,
  STAGE_THRESHOLDS,
  createInitialGrowthState,
  growthFromEvents,
  stageForGrowth,
} from "../src/growth.ts";
import { growthUiLines } from "../src/lines.ts";
import { LOW_ENERGY_THRESHOLD, growthStageLabel, growthStageNote, growthView, nextGrowthStage } from "../src/growthView.ts";

function stateWith(growth, energy = MAX_ENERGY) {
  return { ...createInitialGrowthState(), growth, energy, stage: stageForGrowth(growth) };
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function stageIndex(stage) {
  return GROWTH_STAGES.indexOf(stage);
}

/** Source with comments removed: only user-visible literals should remain. */
function sourceWithoutComments(file) {
  return readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

test("growthView(null) falls back to empty sprout state and registered empty copy", () => {
  const view = growthView(null);
  assert.deepEqual(view, {
    stage: "sprout",
    stageLabel: growthUiLines.stages.sprout,
    stageNote: growthUiLines.stageNotes.sprout,
    progress: 0,
    nextStage: "leaf",
    nextStageLabel: growthUiLines.stages.leaf,
    energy: INITIAL_ENERGY,
    needsRest: false,
    energyNote: growthUiLines.empty,
    growthLabel: growthUiLines.labels.growth,
    energyLabel: growthUiLines.labels.energy,
  });
  assert.equal(view.stageLabel, growthStageLabel("sprout"));
  assert.equal(view.stageNote, growthStageNote("sprout"));
  assert.equal(nextGrowthStage("sprout"), "leaf");
  assert.notEqual(growthView(null), growthView(null));
});

test("each stage starts exactly at its threshold with zero progress, and fruit is always full", () => {
  for (let index = 0; index < GROWTH_STAGES.length; index += 1) {
    const stage = GROWTH_STAGES[index];
    const threshold = STAGE_THRESHOLDS[stage];
    const view = growthView(stateWith(threshold));

    assert.equal(view.stage, stage, `growth=${threshold}`);
    assert.equal(view.stageLabel, growthUiLines.stages[stage]);
    assert.equal(view.stageNote, growthUiLines.stageNotes[stage]);

    const next = GROWTH_STAGES[index + 1] ?? null;
    assert.equal(view.nextStage, next);
    assert.equal(view.nextStageLabel, next === null ? null : growthUiLines.stages[next]);

    if (next === null) {
      assert.equal(view.progress, 1, "fruit stage progress is always 1");
    } else {
      assert.equal(view.progress, 0, `${stage} starts at 0 progress`);
    }

    if (index > 0) {
      const below = growthView(stateWith(threshold - 1));
      assert.equal(below.stage, GROWTH_STAGES[index - 1]);
      const previousThreshold = STAGE_THRESHOLDS[GROWTH_STAGES[index - 1]];
      assert.equal(below.progress, (threshold - 1 - previousThreshold) / (threshold - previousThreshold));
    }
  }

  assert.equal(growthView(stateWith(0)).progress, 0);
  assert.equal(growthView(stateWith(29)).progress, 29 / 30);
  assert.equal(growthView(stateWith(30)).stage, "leaf");
  assert.equal(growthView(stateWith(30)).progress, 0);
  assert.equal(growthView(stateWith(89)).progress, 59 / 60);
  assert.equal(growthView(stateWith(90)).progress, 0);
  assert.equal(growthView(stateWith(239)).progress, 149 / 150);
  assert.equal(growthView(stateWith(240)).progress, 1);
  assert.equal(growthView(stateWith(10_000)).stage, "fruit");
  assert.equal(growthView(stateWith(10_000)).progress, 1);
});

test("progress stays within 0..1, is monotonic inside each stage, and stages never move backwards", () => {
  const limit = STAGE_THRESHOLDS.fruit + 120;
  const previousProgress = new Map();
  let previousStageIndex = 0;

  for (let growth = -1; growth <= limit; growth += 1) {
    const view = growthView(stateWith(growth, MAX_ENERGY));
    assert.equal(view.stage, stageForGrowth(growth), `growth=${growth}`);
    assert.ok(view.progress >= 0 && view.progress <= 1, `growth=${growth} progress=${view.progress}`);

    const index = stageIndex(view.stage);
    assert.ok(index >= previousStageIndex, `stage regressed at growth=${growth}`);
    previousStageIndex = index;

    const last = previousProgress.get(view.stage);
    if (last !== undefined) assert.ok(view.progress >= last, `progress regressed inside ${view.stage} at growth=${growth}`);
    previousProgress.set(view.stage, view.progress);
  }

  assert.equal(growthView(stateWith(Number.POSITIVE_INFINITY)).stage, "fruit");
  assert.equal(growthView(stateWith(Number.POSITIVE_INFINITY)).progress, 1);
  assert.equal(growthView(stateWith(Number.NEGATIVE_INFINITY)).stage, "sprout");
  assert.equal(growthView(stateWith(Number.NEGATIVE_INFINITY)).progress, 0);
  assert.equal(growthView(stateWith(-40)).stage, "sprout");
  assert.equal(growthView(stateWith(-40)).progress, 0);
  assert.equal(growthView(stateWith(Number.NaN)).stage, "sprout");
  assert.equal(growthView(stateWith(Number.NaN)).progress, 0);
});

test("needsRest flips at the half-initial-energy threshold and picks the matching copy", () => {
  assert.equal(LOW_ENERGY_THRESHOLD, INITIAL_ENERGY / 2);

  const cases = [
    [MIN_ENERGY, true],
    [LOW_ENERGY_THRESHOLD - 1, true],
    [LOW_ENERGY_THRESHOLD, true],
    [LOW_ENERGY_THRESHOLD + 1, false],
    [MAX_ENERGY, false],
  ];
  for (const [energy, expected] of cases) {
    const view = growthView(stateWith(STAGE_THRESHOLDS.leaf, energy));
    assert.equal(view.energy, energy);
    assert.equal(view.needsRest, expected, `energy=${energy}`);
    assert.equal(view.energyNote, expected ? growthUiLines.energyLow : growthUiLines.energyFull, `energy=${energy}`);
  }
});

test("energy is clamped into the model range and never becomes NaN", () => {
  assert.equal(growthView(stateWith(0, 150)).energy, MAX_ENERGY);
  assert.equal(growthView(stateWith(0, -10)).energy, MIN_ENERGY);
  assert.equal(growthView(stateWith(0, MIN_ENERGY)).energy, MIN_ENERGY);
  assert.equal(growthView(stateWith(0, Number.POSITIVE_INFINITY)).energy, MAX_ENERGY);
  assert.equal(growthView(stateWith(0, Number.NEGATIVE_INFINITY)).energy, MIN_ENERGY);
  assert.equal(growthView(stateWith(0, Number.NaN)).energy, INITIAL_ENERGY);
  assert.equal(growthView(stateWith(0, Number.NaN)).needsRest, false);

  for (const energy of [Number.NEGATIVE_INFINITY, -10, 0, 25, 30, 60, MAX_ENERGY, 150, Number.POSITIVE_INFINITY, Number.NaN]) {
    const view = growthView(stateWith(30, energy));
    assert.ok(Number.isFinite(view.energy), `energy=${energy}`);
    assert.ok(view.energy >= MIN_ENERGY && view.energy <= MAX_ENERGY, `energy=${energy}`);
  }
});

test("every displayed copy field is read from growthUiLines instead of being hardcoded", () => {
  assert.deepEqual(Object.keys(growthUiLines.stages).sort(), [...GROWTH_STAGES].sort());
  assert.deepEqual(Object.keys(growthUiLines.stageNotes).sort(), [...GROWTH_STAGES].sort());

  const samples = [
    growthView(null),
    growthView(stateWith(0)),
    growthView(stateWith(STAGE_THRESHOLDS.leaf, MAX_ENERGY)),
    growthView(stateWith(STAGE_THRESHOLDS.flower, LOW_ENERGY_THRESHOLD)),
    growthView(stateWith(STAGE_THRESHOLDS.fruit, MIN_ENERGY)),
    growthView(stateWith(10_000)),
  ];
  for (const view of samples) {
    assert.equal(view.stageLabel, growthUiLines.stages[view.stage]);
    assert.equal(view.stageNote, growthUiLines.stageNotes[view.stage]);
    assert.equal(view.growthLabel, growthUiLines.labels.growth);
    assert.equal(view.energyLabel, growthUiLines.labels.energy);
    if (view.nextStage === null) {
      assert.equal(view.nextStageLabel, null);
      assert.equal(view.stage, "fruit");
    } else {
      assert.equal(view.nextStageLabel, growthUiLines.stages[view.nextStage]);
      assert.equal(view.nextStageLabel, growthStageLabel(view.nextStage));
    }
  }
});

test("the next-stage chain ends at fruit and is derived from the registered stage order", () => {
  for (let index = 0; index < GROWTH_STAGES.length; index += 1) {
    const stage = GROWTH_STAGES[index];
    const expected = GROWTH_STAGES[index + 1] ?? null;
    assert.equal(nextGrowthStage(stage), expected);
    assert.equal(growthView(stateWith(STAGE_THRESHOLDS[stage])).nextStage, expected);
  }
  assert.equal(nextGrowthStage("fruit"), null);
});

test("growthView never mutates its input and returns a fresh object each call", () => {
  const state = deepFreeze(growthFromEvents([
    { id: "f-1", kind: "focus_completed", atMs: 1000, completedSeconds: 25 * 60 },
    { id: "b-1", kind: "break_completed", atMs: 2000, completedSeconds: 5 * 60 },
  ]));
  const snapshot = JSON.parse(JSON.stringify(state));

  const first = growthView(state);
  const second = growthView(state);

  assert.deepEqual(JSON.parse(JSON.stringify(state)), snapshot);
  assert.equal(state.stage, stageForGrowth(state.growth));
  assert.notEqual(first, state);
  assert.notEqual(first, second);
  assert.deepEqual(first, second);

  const nullFirst = growthView(null);
  const nullSecond = growthView(null);
  assert.notEqual(nullFirst, nullSecond);
});

test("the panel and view modules keep no bare Chinese copy outside the registered tables", () => {
  const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;
  for (const file of ["GrowthPanel.tsx", "growthView.ts", "growthPanel.css"]) {
    assert.equal(CJK.test(sourceWithoutComments(file)), false, `${file} contains unregistered copy`);
  }
});
