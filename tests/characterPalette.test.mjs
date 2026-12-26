import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { characters } from "../src/characters.ts";
import { characterPalette, paletteVars } from "../src/characterPalette.ts";

const SOURCE_URL = new URL("../src/characterPalette.ts", import.meta.url);
const SOURCE_PATH = fileURLToPath(SOURCE_URL);
const VAR_KEYS = ["--character-accent", "--character-glow", "--character-shadow"];

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const RGBA_COLOR = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*\)$/;

/** Every delivered color must be a parseable #rrggbb or rgba() string. */
function assertColor(value, label) {
  assert.equal(typeof value, "string", `${label} must be a string, got ${typeof value}`);
  if (HEX_COLOR.test(value)) return;
  const match = RGBA_COLOR.exec(value);
  assert.ok(match, `${label} must be #rrggbb or rgba(): ${JSON.stringify(value)}`);
  for (const channel of match.slice(1, 4)) {
    const number = Number(channel);
    assert.ok(number >= 0 && number <= 255, `${label} channel out of range: ${value}`);
  }
  const alpha = Number(match[4]);
  assert.ok(alpha > 0 && alpha <= 1, `${label} alpha must be within (0, 1]: ${value}`);
}

test("every registered character has a complete, valid palette", () => {
  assert.equal(characters.length, 25, "the roster is expected to hold 25 companions");
  for (const { id } of characters) {
    const palette = characterPalette(id);
    assert.deepEqual(Object.keys(palette).sort(), ["accent", "glow", "shadow"], `${id} palette shape`);
    assertColor(palette.accent, `${id}.accent`);
    assertColor(palette.glow, `${id}.glow`);
    assertColor(palette.shadow, `${id}.shadow`);
  }
});

test("accents are distinct across the roster so no two companions share a hue", () => {
  const accents = characters.map(({ id }) => characterPalette(id).accent.toLowerCase());
  assert.equal(new Set(accents).size, accents.length, `duplicate accents: ${JSON.stringify(accents)}`);
});

test("paletteVars exposes exactly the three custom properties and matches the palette", () => {
  for (const { id } of characters) {
    const palette = characterPalette(id);
    const vars = paletteVars(id);
    assert.deepEqual(Object.keys(vars).sort(), [...VAR_KEYS].sort(), `${id} vars shape`);
    assert.equal(vars["--character-accent"], palette.accent, `${id} accent var`);
    assert.equal(vars["--character-glow"], palette.glow, `${id} glow var`);
    assert.equal(vars["--character-shadow"], palette.shadow, `${id} shadow var`);
  }
});

test("unknown ids fall back to the tomato palette", () => {
  const fallback = characterPalette("tomato");
  const unknownIds = [
    "unknown-character",
    "TOMATO",
    "",
    " hello_kitty",
    "hello_kitty ",
    "constructor",
    "__proto__",
    "hasOwnProperty",
    "toString",
  ];
  for (const id of unknownIds) {
    assert.deepEqual(characterPalette(id), fallback, `expected tomato fallback for ${JSON.stringify(id)}`);
  }
});

test("repeated calls are stable, return fresh objects and never mutate the table", () => {
  const baseline = {};
  for (const { id } of characters) baseline[id] = characterPalette(id);

  const first = characterPalette("peach");
  first.accent = "#000000";
  first.glow = "rgba(0, 0, 0, 0)";
  first.shadow = "hacked";

  const second = characterPalette("peach");
  assert.deepEqual(second, baseline.peach, "mutating a returned palette must not leak into later calls");
  assert.notEqual(first, second, "each call returns its own object");

  for (const { id } of characters) {
    assert.deepEqual(characterPalette(id), baseline[id], `${id} must stay stable across calls`);
    assert.equal(paletteVars(id)["--character-accent"], baseline[id].accent, `${id} vars stay stable`);
  }
});

test("the input value is never modified", () => {
  const frozen = Object.freeze({ id: "peach" });
  const palette = characterPalette(frozen);
  assert.deepEqual(palette, characterPalette("tomato"), "non-string runtime input resolves to the fallback");
  assert.deepEqual(frozen, { id: "peach" }, "the input object must be left untouched");
  assert.ok(Object.isFrozen(frozen));
});

test("palette source stays pure: ASCII only, no Tauri or DOM access", () => {
  const source = readFileSync(SOURCE_PATH, "utf8");

  assert.ok(source.length > 0, "source must not be empty");
  assert.ok(!/[\u0080-\uFFFF]/.test(source), "source must stay ASCII-only (no raw Chinese text)");

  const forbidden = [
    /@tauri-apps/,
    /\binvoke\b/,
    /\bTauri\b/,
    /\bdocument\b/,
    /\bwindow\b/,
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bfetch\b/,
    /\bnavigator\b/,
    /\bDate\b/,
    /\bperformance\b/,
    /\bMath\.random\b/,
    /\bsetTimeout\b/,
    /\bconsole\b/,
    /\brequire\b/,
  ];
  for (const pattern of forbidden) {
    assert.ok(!pattern.test(source), `palette source must not contain ${pattern}`);
  }

  assert.match(source, /^import type \{ CharacterId \} from "\.\/characters\.ts";$/m, "characters are type-only imported");
});
