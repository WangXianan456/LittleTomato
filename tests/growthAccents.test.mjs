import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  GROWTH_STAGES,
  MAX_GROWTH,
  STAGE_THRESHOLDS,
  createInitialGrowthState,
  stageForGrowth,
} from "../src/growth.ts";
import { growthUiLines } from "../src/lines.ts";
import { growthView } from "../src/growthView.ts";
import {
  ACCENT_SCALES,
  GROWTH_ACCENT_KINDS,
  MAX_ACCENT_COUNT,
  MIN_ACCENT_COUNT,
  growthAccent,
} from "../src/growthAccentModel.ts";

/** Same construction as the growth view tests: a snapshot at a given growth value. */
function stateWith(growth, energy = 100) {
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

/** CJK radicals, punctuation and full-width forms: user-visible copy must be registered. */
const CJK = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;

function readSource(file) {
  return readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
}

/** Source with comments removed: only executable code and literals remain. */
function sourceWithoutComments(file) {
  return readSource(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

test("growthAccent(null) falls back to a safe, single-sprout default", () => {
  const accent = growthAccent(null);
  assert.deepEqual(accent, {
    stage: "sprout",
    kind: "sprout",
    count: MIN_ACCENT_COUNT,
    scale: ACCENT_SCALES.sprout,
    label: growthUiLines.stages.sprout,
    progress: 0,
  });
  assert.equal(accent.count, 1);
  assert.ok(accent.scale >= 0.6 && accent.scale <= 1, "default scale stays in range");
  assert.notEqual(growthAccent(null), growthAccent(null), "each call returns a fresh object");
});

test("the four stages map to their own accent with a monotonic count and scale", () => {
  const accents = GROWTH_STAGES.map(stage => growthAccent(stateWith(STAGE_THRESHOLDS[stage])));

  assert.deepEqual(Object.keys(GROWTH_ACCENT_KINDS).sort(), [...GROWTH_STAGES].sort());
  assert.equal(accents.length, GROWTH_STAGES.length);

  let previousCount = 0;
  let previousScale = 0;
  for (let index = 0; index < accents.length; index += 1) {
    const stage = GROWTH_STAGES[index];
    const accent = accents[index];

    assert.equal(accent.stage, stage, `stage at threshold ${STAGE_THRESHOLDS[stage]}`);
    assert.equal(accent.kind, GROWTH_ACCENT_KINDS[stage]);
    assert.ok(["sprout", "leaf", "flower", "fruit"].includes(accent.kind));

    assert.ok(Number.isInteger(accent.count), `count is an integer: ${accent.count}`);
    assert.ok(accent.count >= MIN_ACCENT_COUNT && accent.count <= MAX_ACCENT_COUNT, `count in 1..3: ${accent.count}`);
    assert.ok(accent.count >= previousCount, `count grows with stage: ${accent.count} < ${previousCount}`);

    assert.ok(accent.scale >= 0.6 && accent.scale <= 1, `scale in 0.6..1: ${accent.scale}`);
    assert.ok(accent.scale >= previousScale, `scale grows with stage: ${accent.scale} < ${previousScale}`);

    assert.equal(accent.label, growthUiLines.stages[stage]);

    previousCount = accent.count;
    previousScale = accent.scale;
  }

  assert.equal(accents[0].count, MIN_ACCENT_COUNT, "sprout starts with exactly one decoration");
  assert.equal(Math.min(...accents.map(accent => accent.scale)), accents[0].scale, "sprout is the smallest");
  assert.ok(new Set(accents.map(accent => accent.count)).size >= 2, "count really increases across stages");
});

test("stage is always the one derived by stageForGrowth and kind follows the stage", () => {
  const limit = STAGE_THRESHOLDS.fruit + 40;
  let previousStageIndex = 0;

  for (let growth = 0; growth <= limit; growth += 1) {
    const accent = growthAccent(stateWith(growth));
    assert.equal(accent.stage, stageForGrowth(growth), `growth=${growth}`);
    assert.equal(accent.kind, GROWTH_ACCENT_KINDS[accent.stage]);

    const index = stageIndex(accent.stage);
    assert.ok(index >= previousStageIndex, `stage regressed at growth=${growth}`);
    previousStageIndex = index;
  }
});

test("progress hits the stage boundaries exactly and stays inside 0..1", () => {
  // Documented boundaries (thresholds live in growth.ts; this pins the contract).
  assert.equal(growthAccent(stateWith(0)).progress, 0);
  assert.equal(growthAccent(stateWith(29)).progress, 29 / 30);
  assert.equal(growthAccent(stateWith(30)).stage, "leaf");
  assert.equal(growthAccent(stateWith(30)).progress, 0);
  assert.equal(growthAccent(stateWith(89)).progress, 59 / 60);
  assert.equal(growthAccent(stateWith(90)).stage, "flower");
  assert.equal(growthAccent(stateWith(90)).progress, 0);
  assert.equal(growthAccent(stateWith(239)).progress, 149 / 150);
  assert.equal(growthAccent(stateWith(240)).stage, "fruit");
  assert.equal(growthAccent(stateWith(240)).progress, 1, "fruit stage is always full");
  assert.equal(growthAccent(stateWith(MAX_GROWTH)).progress, 1);

  for (let index = 0; index < GROWTH_STAGES.length; index += 1) {
    const stage = GROWTH_STAGES[index];
    const threshold = STAGE_THRESHOLDS[stage];
    const start = growthAccent(stateWith(threshold));
    assert.equal(start.stage, stage, `threshold ${threshold}`);
    if (GROWTH_STAGES[index + 1] === undefined) {
      assert.equal(start.progress, 1, "the last stage reports full progress");
    } else {
      assert.equal(start.progress, 0, `${stage} starts at 0 progress`);
    }
  }

  const samples = [
    Number.NEGATIVE_INFINITY,
    -40,
    -1,
    0,
    1,
    29,
    30,
    31,
    89,
    90,
    91,
    239,
    240,
    241,
    421,
    10_000,
    Number.POSITIVE_INFINITY,
    Number.NaN,
  ];
  for (const growth of samples) {
    const accent = growthAccent(stateWith(growth));
    assert.ok(accent.progress >= 0 && accent.progress <= 1, `progress=${accent.progress} growth=${growth}`);
    assert.equal(accent.stage, stageForGrowth(growth), `stage growth=${growth}`);
    // Parity with the growth panel keeps the bar and the decorations in sync.
    const view = growthView(stateWith(growth));
    assert.equal(accent.progress, view.progress, `progress parity growth=${growth}`);
    assert.equal(accent.stage, view.stage, `stage parity growth=${growth}`);
    assert.equal(accent.label, view.stageLabel, `label parity growth=${growth}`);
  }
});

test("negative and NaN growth values snap to zero and stay in sprout", () => {
  assert.equal(growthAccent(stateWith(-1)).stage, "sprout");
  assert.equal(growthAccent(stateWith(-1)).progress, 0);
  assert.equal(growthAccent(stateWith(-40)).stage, "sprout");
  assert.equal(growthAccent(stateWith(-40)).progress, 0);
  assert.equal(growthAccent(stateWith(Number.NaN)).stage, "sprout");
  assert.equal(growthAccent(stateWith(Number.NaN)).progress, 0);
  assert.equal(growthAccent(stateWith(Number.NaN)).count, MIN_ACCENT_COUNT);
});

test("every label comes from growthUiLines.stages and never from the module itself", () => {
  const samples = [
    null,
    stateWith(0),
    stateWith(STAGE_THRESHOLDS.leaf),
    stateWith(STAGE_THRESHOLDS.flower),
    stateWith(STAGE_THRESHOLDS.fruit),
    stateWith(10_000),
  ];
  for (const state of samples) {
    const accent = growthAccent(state);
    assert.equal(accent.label, growthUiLines.stages[accent.stage]);
    assert.equal(typeof accent.label, "string");
    assert.ok(accent.label.length > 0);
  }
});

test("damaged or untrusted input never throws and still yields a renderable accent", () => {
  const inputs = [
    null,
    undefined,
    {},
    [],
    "leaf",
    42,
    Object.create(null),
    { growth: "12" },
    { growth: null },
    { growth: Number.NaN },
    { growth: Number.POSITIVE_INFINITY },
    { growth: -40 },
    { growth: { valueOf: () => 30 } },
    { get growth() { throw new Error("boom"); } },
  ];

  for (const [index, input] of inputs.entries()) {
    const accent = growthAccent(input);
    assert.ok(GROWTH_STAGES.includes(accent.stage), `stage for damaged input #${index}`);
    assert.ok(GROWTH_ACCENT_KINDS[accent.stage] === accent.kind);
    assert.ok(Number.isFinite(accent.count) && Number.isInteger(accent.count), "count stays usable");
    assert.ok(accent.count >= MIN_ACCENT_COUNT && accent.count <= MAX_ACCENT_COUNT);
    assert.ok(Number.isFinite(accent.scale) && accent.scale >= 0.6 && accent.scale <= 1, "scale stays usable");
    assert.ok(Number.isFinite(accent.progress) && accent.progress >= 0 && accent.progress <= 1, "progress stays usable");
    assert.equal(accent.label, growthUiLines.stages[accent.stage]);
  }
});

test("growthAccent never mutates its input and returns a fresh object each call", () => {
  const state = deepFreeze(stateWith(STAGE_THRESHOLDS.flower + 7));
  const snapshot = JSON.parse(JSON.stringify(state));

  const first = growthAccent(state);
  const second = growthAccent(state);

  assert.deepEqual(JSON.parse(JSON.stringify(state)), snapshot, "input snapshot unchanged");
  assert.equal(state.stage, stageForGrowth(state.growth), "input stage untouched");
  assert.notEqual(first, state);
  assert.notEqual(first, second);
  assert.deepEqual(first, second);
});

test("the accent module derives everything from growth.ts and the registered copy table", () => {
  const raw = readSource("growthAccentModel.ts");
  const source = sourceWithoutComments("growthAccentModel.ts");

  assert.equal(CJK.test(source), false, "user-visible copy must come from src/lines.ts");
  for (const required of [
    'from "./growth.ts"',
    'from "./lines.ts"',
    "GROWTH_STAGES",
    "STAGE_THRESHOLDS",
    "stageForGrowth",
    "growthUiLines",
  ]) {
    assert.ok(raw.includes(required), `missing ${required}`);
  }

  // Thresholds are owned by growth.ts: no threshold number may appear in this module.
  for (const threshold of Object.values(STAGE_THRESHOLDS).filter(value => value > 0)) {
    const pattern = new RegExp(`(^|[^\\d.])${threshold}([^\\d.]|$)`);
    assert.equal(pattern.test(source), false, `hardcoded threshold ${threshold} found in growthAccentModel.ts`);
  }
});

test("the accent layer is SVG-only, hidden from AT, and free of Tauri or bundled images", () => {
  const raw = readSource("GrowthAccents.tsx");
  assert.equal(CJK.test(raw), false, "the decorative layer hardcodes no Chinese copy");

  const imports = [...new Set([
    ...[...raw.matchAll(/from\s+["']([^"']+)["']/g)].map(match => match[1]),
    ...[...raw.matchAll(/import\s+["']([^"']+)["']/g)].map(match => match[1]),
  ])].sort();
  assert.deepEqual(imports, ["./growthAccents.css", "./growthAccentModel.ts", "react"].sort());

  for (const required of [
    'aria-hidden="true"',
    "<svg",
    "viewBox",
    "accent.count",
    "accent.progress",
    "accent.scale",
    "reducedMotion",
    "is-reduced-motion",
    "--growth-open",
    "--growth-scale",
    'import "./growthAccents.css"',
  ]) {
    assert.ok(raw.includes(required), `missing ${required}`);
  }

  for (const forbidden of [
    "invoke",
    "@tauri-apps",
    "fetch(",
    "localStorage",
    "sessionStorage",
    "dangerouslySetInnerHTML",
    "<img",
    "src=",
    "assets/",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".gif",
    "url(",
    "https://",
    "http://",
  ]) {
    assert.equal(raw.includes(forbidden), false, `unexpected ${forbidden}`);
  }
});

test("the stylesheet stays decorative, follows --pet-scale and honours reduced motion", () => {
  const css = readSource("growthAccents.css");

  for (const required of [
    ".growth-accents",
    "position: absolute",
    "pointer-events: none",
    "z-index",
    "var(--growth-scale",
    "var(--growth-open",
    "--pet-scale",
    '[data-theme="dark"]',
    ".reduce-motion",
    "prefers-reduced-motion",
    "is-reduced-motion",
    "animation-delay",
    "@keyframes growth-accent-sway",
  ]) {
    assert.ok(css.includes(required), `missing ${required}`);
  }

  // Decoration only: no background images, no external assets, no plugin imports.
  for (const forbidden of ["url(", "background-image", "assets/", ".png", ".jpg", ".jpeg", ".gif", "@import"]) {
    assert.equal(css.includes(forbidden), false, `unexpected ${forbidden}`);
  }

  // Every animation duration stays at or below 2s and every sway stays low amplitude.
  const durations = [...css.matchAll(/([0-9]*\.?[0-9]+)(ms|s)(?![a-z])/g)].map(match => {
    const value = Number.parseFloat(match[1]);
    return match[2] === "ms" ? value / 1000 : value;
  });
  assert.ok(durations.length > 0, "the sway animation declares a duration");
  for (const seconds of durations) assert.ok(seconds <= 2, `animation longer than 2s: ${seconds}s`);

  const rotations = [...css.matchAll(/rotate\(-?([0-9]*\.?[0-9]+)deg\)/g)].map(match => Number.parseFloat(match[1]));
  assert.ok(rotations.length > 0, "the sway animation rotates the decoration");
  for (const degrees of rotations) assert.ok(degrees <= 6, `sway too wide: ${degrees}deg`);
});
