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
  stageForGrowth,
} from "../src/growth.ts";
import { growthUiLines, reminderActionLines } from "../src/lines.ts";
import { LOW_ENERGY_THRESHOLD } from "../src/growthView.ts";
import { growthStats } from "../src/growthStats.ts";

function stateWith(growth, energy = MAX_ENERGY, focusCompleted = 0, breakCompleted = 0) {
  return { ...createInitialGrowthState(), growth, energy, stage: stageForGrowth(growth), focusCompleted, breakCompleted };
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** CJK radicals, punctuation and full-width forms: user-visible copy must be registered. */
const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;

function readSource(file) {
  return readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
}

/** Source with comments removed: only executable code, literals and attributes remain. */
function sourceWithoutComments(file) {
  return readSource(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

/** The stage is not part of GrowthStats, so it is recovered from the registered label table. */
function stageFromLabel(label) {
  const stage = GROWTH_STAGES.find(candidate => growthUiLines.stages[candidate] === label);
  assert.ok(stage, `unregistered stage label: ${label}`);
  return stage;
}

test("growthStats(null) falls back to the empty sprout profile with registered copy", () => {
  const stats = growthStats(null);
  assert.deepEqual(stats, {
    stageLabel: growthUiLines.stages.sprout,
    stageNote: growthUiLines.stageNotes.sprout,
    focusCount: 0,
    breakCount: 0,
    energy: INITIAL_ENERGY,
    growth: 0,
    restMinutes: 0,
    needsRest: false,
    labels: { growth: growthUiLines.labels.growth, energy: growthUiLines.labels.energy },
  });
  assert.notEqual(growthStats(null), growthStats(null), "each call returns a fresh object");
  assert.notEqual(growthStats(null).labels, growthStats(null).labels, "labels are not shared between calls");
});

test("a normal profile maps stage, counters, energy and growth one to one", () => {
  const stats = growthStats(stateWith(52, 44, 7, 3));
  assert.deepEqual(stats, {
    stageLabel: growthUiLines.stages.leaf,
    stageNote: growthUiLines.stageNotes.leaf,
    focusCount: 7,
    breakCount: 3,
    energy: 44,
    growth: 52,
    restMinutes: 0,
    needsRest: false,
    labels: { growth: growthUiLines.labels.growth, energy: growthUiLines.labels.energy },
  });

  assert.equal(growthStats(stateWith(0, 60)).stageLabel, growthUiLines.stages.sprout);
  assert.equal(growthStats(stateWith(STAGE_THRESHOLDS.flower, 60)).stageLabel, growthUiLines.stages.flower);
  assert.equal(growthStats(stateWith(10_000, 60)).stageLabel, growthUiLines.stages.fruit);
  assert.equal(growthStats(stateWith(10_000, 60)).stageNote, growthUiLines.stageNotes.fruit);
});

test("every stage is derived from the growth value at its own threshold", () => {
  for (const stage of GROWTH_STAGES) {
    const stats = growthStats(stateWith(STAGE_THRESHOLDS[stage], MAX_ENERGY, 1, 1));
    assert.equal(stats.stageLabel, growthUiLines.stages[stage], `threshold ${STAGE_THRESHOLDS[stage]}`);
    assert.equal(stats.stageNote, growthUiLines.stageNotes[stage]);
    assert.equal(stats.growth, STAGE_THRESHOLDS[stage]);
    assert.equal(stats.focusCount, 1);
    assert.equal(stats.breakCount, 1);
  }

  // A stage stored in the snapshot is never trusted: the growth value wins.
  const lying = { ...stateWith(STAGE_THRESHOLDS.fruit, 60), stage: "sprout" };
  assert.equal(growthStats(lying).stageLabel, growthUiLines.stages.fruit);
});

test("needsRest flips on both sides of the shared low-energy threshold", () => {
  assert.equal(LOW_ENERGY_THRESHOLD, INITIAL_ENERGY / 2);

  const cases = [
    [MIN_ENERGY, true],
    [LOW_ENERGY_THRESHOLD - 1, true],
    [LOW_ENERGY_THRESHOLD, true],
    [LOW_ENERGY_THRESHOLD + 1, false],
    [MAX_ENERGY, false],
  ];
  for (const [energy, expected] of cases) {
    const stats = growthStats(stateWith(STAGE_THRESHOLDS.leaf, energy));
    assert.equal(stats.energy, energy, `energy=${energy}`);
    assert.equal(stats.needsRest, expected, `energy=${energy}`);
  }
});

test("energy and counts are clamped and never produce NaN or negative values", () => {
  assert.equal(growthStats(stateWith(0, 150)).energy, MAX_ENERGY);
  assert.equal(growthStats(stateWith(0, -10)).energy, MIN_ENERGY);
  assert.equal(growthStats(stateWith(0, Number.POSITIVE_INFINITY)).energy, MAX_ENERGY);
  assert.equal(growthStats(stateWith(0, Number.NEGATIVE_INFINITY)).energy, MIN_ENERGY);
  assert.equal(growthStats(stateWith(0, Number.NaN)).energy, INITIAL_ENERGY);
  assert.equal(growthStats(stateWith(0, Number.NaN)).needsRest, false);

  for (const energy of [Number.NEGATIVE_INFINITY, -10, 0, 25, 29, 30, 31, 60, MAX_ENERGY, 150, Number.POSITIVE_INFINITY, Number.NaN]) {
    const stats = growthStats(stateWith(30, energy));
    assert.ok(Number.isFinite(stats.energy), `energy=${String(energy)}`);
    assert.ok(stats.energy >= MIN_ENERGY && stats.energy <= MAX_ENERGY, `energy=${String(energy)}`);
  }

  assert.equal(growthStats(stateWith(0, 60, -3, -1)).focusCount, 0);
  assert.equal(growthStats(stateWith(0, 60, -3, -1)).breakCount, 0);
  assert.equal(growthStats(stateWith(0, 60, 2.7, 4.9)).focusCount, 2);
  assert.equal(growthStats(stateWith(0, 60, 2.7, 4.9)).breakCount, 4);
});

test("every displayed copy field is read from the registered lines table", () => {
  assert.deepEqual(Object.keys(growthUiLines.stages).sort(), [...GROWTH_STAGES].sort());
  assert.deepEqual(Object.keys(growthUiLines.stageNotes).sort(), [...GROWTH_STAGES].sort());

  const samples = [
    growthStats(null),
    growthStats(stateWith(0, MAX_ENERGY)),
    growthStats(stateWith(STAGE_THRESHOLDS.leaf, LOW_ENERGY_THRESHOLD)),
    growthStats(stateWith(STAGE_THRESHOLDS.flower, MIN_ENERGY)),
    growthStats(stateWith(STAGE_THRESHOLDS.fruit, MAX_ENERGY)),
    growthStats(stateWith(10_000, 60)),
  ];
  for (const stats of samples) {
    const stage = stageFromLabel(stats.stageLabel);
    assert.equal(stats.stageLabel, growthUiLines.stages[stage]);
    assert.equal(stats.stageNote, growthUiLines.stageNotes[stage]);
    assert.equal(stats.labels.growth, growthUiLines.labels.growth);
    assert.equal(stats.labels.energy, growthUiLines.labels.energy);
  }

  // The two counter labels are registered words from lines.ts (growthUiLines has no
  // count labels yet); both the component and this test only read registered tables.
  assert.equal(typeof reminderActionLines.focus, "string");
  assert.equal(typeof reminderActionLines.rest, "string");

  const component = sourceWithoutComments("GrowthStatsCard.tsx");
  assert.match(component, /from "\.\/lines\.ts"/);
  assert.match(component, /growthUiLines/);
  assert.match(component, /reminderActionLines/);
  assert.match(component, /role="progressbar"/);
  assert.match(component, /aria-valuetext/);
  assert.equal(CJK.test(component), false, "GrowthStatsCard.tsx contains unregistered copy");
  assert.doesNotMatch(component, /@tauri-apps/, "GrowthStatsCard.tsx must not call Tauri");
  assert.doesNotMatch(component, /\binvoke\b/, "GrowthStatsCard.tsx must not invoke commands");
  assert.equal(CJK.test(sourceWithoutComments("growthStats.css")), false, "growthStats.css contains unregistered copy");
});

test("growthStats never mutates the snapshot and never depends on wall-clock time", () => {
  const state = deepFreeze(stateWith(73, 41, 5, 2));
  const snapshot = JSON.parse(JSON.stringify(state));

  const first = growthStats(state);
  const second = growthStats(state);

  assert.deepEqual(JSON.parse(JSON.stringify(state)), snapshot);
  assert.notEqual(first, state);
  assert.notEqual(first, second);
  assert.deepEqual(first, second);
  assert.notEqual(first.labels, second.labels);

  // Purity is a source-level guarantee too: no clock, DOM, storage or Tauri in the mapper.
  const source = sourceWithoutComments("growthStats.ts");
  assert.doesNotMatch(source, /Date/);
  assert.doesNotMatch(source, /window\.|document\.|localStorage/);
  assert.doesNotMatch(source, /@tauri-apps/);
  assert.doesNotMatch(source, /\binvoke\b/);
});

test("corrupted snapshots fall back safely instead of throwing", () => {
  const damaged = [
    undefined,
    null,
    [],
    "damaged",
    42,
    true,
    {},
    { growth: "bad", energy: "bad", focusCompleted: "bad", breakCompleted: "bad" },
    { growth: Number.NaN, energy: Number.NaN, focusCompleted: Number.NaN, breakCompleted: Number.NaN },
    { growth: Number.POSITIVE_INFINITY, energy: Number.POSITIVE_INFINITY, focusCompleted: Number.POSITIVE_INFINITY, breakCompleted: Number.POSITIVE_INFINITY },
    { growth: -100, energy: -20, focusCompleted: -4, breakCompleted: 1.5 },
    { schemaVersion: 1, growth: 240, energy: 60, stage: "sprout", focusCompleted: 0, breakCompleted: 0, appliedEventIds: [] },
  ];

  for (const input of damaged) {
    assert.doesNotThrow(() => growthStats(input), `input=${String(input)}`);
    const stats = growthStats(input);
    assert.ok(GROWTH_STAGES.includes(stageFromLabel(stats.stageLabel)), `input=${String(input)}`);
    assert.equal(stats.stageNote, growthUiLines.stageNotes[stageFromLabel(stats.stageLabel)]);
    assert.ok(Number.isFinite(stats.growth) && stats.growth >= 0, `growth for ${String(input)}`);
    assert.ok(Number.isFinite(stats.focusCount) && stats.focusCount >= 0, `focusCount for ${String(input)}`);
    assert.ok(Number.isFinite(stats.breakCount) && stats.breakCount >= 0, `breakCount for ${String(input)}`);
    assert.ok(Number.isFinite(stats.energy) && stats.energy >= MIN_ENERGY && stats.energy <= MAX_ENERGY, `energy for ${String(input)}`);
    assert.ok(Number.isInteger(stats.focusCount) && Number.isInteger(stats.breakCount), `integer counts for ${String(input)}`);
    assert.equal(stats.restMinutes, 0, `restMinutes for ${String(input)}`);
    assert.equal(typeof stats.needsRest, "boolean");
  }

  // A missing/damaged growth field reads as 0 rather than losing the whole profile.
  const partial = { ...createInitialGrowthState(), growth: Number.NaN, energy: 60 };
  const stats = growthStats(partial);
  assert.equal(stats.stageLabel, growthUiLines.stages.sprout);
  assert.equal(stats.growth, 0);
  assert.equal(stats.energy, 60);
});

test("the stats panel wires the card at the top of the page and refreshes every 10s", () => {
  const panel = sourceWithoutComments("StatsPanel.tsx");
  assert.match(panel, /import GrowthStatsCard from "\.\/GrowthStatsCard\.tsx"/);
  assert.match(panel, /import \{ growthStats \} from "\.\/growthStats\.ts"/);
  assert.match(panel, /<GrowthStatsCard stats=\{growthStats\(growth\)\} \/>/);
  assert.match(panel, /normalizeGrowthState/);
  assert.match(panel, /createStateStore/);
  assert.match(panel, /reader\.reload\(\)/);
  assert.match(panel, /10_000/);
  assert.match(panel, /window\.clearInterval/);

  // The card sits before the seven-day bars, after the page heading.
  const cardIndex = panel.indexOf("<GrowthStatsCard");
  const chartIndex = panel.indexOf("stats-chart-card");
  assert.ok(cardIndex > 0 && chartIndex > cardIndex, "growth card renders before the chart");
});
