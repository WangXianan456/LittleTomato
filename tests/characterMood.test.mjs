import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Wave E guards for the character mood atmosphere layer.
 *
 * Two deliverables are pinned here: `src/characterMood.css` (pet mood / sleeping /
 * lifted filters, plus the settings card glow) and the minimal palette wiring in
 * `src/SettingsPanel.tsx`. The assertions stay static and offline: no browser, no
 * Tauri, no network.
 */
const CSS_PATH = new URL("../src/characterMood.css", import.meta.url);
const APP_CSS_PATH = new URL("../src/App.css", import.meta.url);
const ART_CSS_PATH = new URL("../src/artCharacters.css", import.meta.url);
const SETTINGS_PATH = new URL("../src/SettingsPanel.tsx", import.meta.url);

const rawCss = readFileSync(CSS_PATH, "utf8");
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, "");
const appCss = readFileSync(APP_CSS_PATH, "utf8");
const artCss = readFileSync(ART_CSS_PATH, "utf8");
const settings = readFileSync(SETTINGS_PATH, "utf8");

/** The drop shadow the raster art already draws on the lifted pet. */
const LIFT_DROP_SHADOW = "drop-shadow(0 6px 4px #29303b22)";

/** Selectors that carry the mood state. */
const MOOD_RULES = [
  `.tomato[data-mood="focus"] .art-image`,
  `.tomato[data-mood="rest"] .art-image`,
  `.tomato[data-mood="celebrate"] .art-image`,
  `[data-sleeping="true"] .tomato .art-image`,
  `.pet-stage[data-lifted="true"] .tomato .art-image`,
];

/** Declarations of the single rule that starts at `marker`. */
function ruleBody(source, marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `missing a rule for ${marker}`);
  const open = source.indexOf("{", start);
  const close = source.indexOf("}", open);
  assert.ok(open >= 0 && close > open, `malformed rule for ${marker}`);
  return source.slice(open + 1, close);
}

/** Every numeric argument of one filter function, across the whole stylesheet. */
function filterNumbers(source, fn) {
  return [...source.matchAll(new RegExp(`${fn}\\(([0-9.]+)\\)`, "g"))].map(match => Number.parseFloat(match[1]));
}

test("the stylesheet declares one rule per mood, the sleeping state and the lifted state", () => {
  assert.ok(rawCss.length > 0, "characterMood.css must not be empty");
  for (const marker of MOOD_RULES) {
    assert.ok(css.includes(marker), `missing selector ${marker}`);
  }
  // The pinned mood values also appear verbatim, so a rename cannot silently drop one.
  for (const mood of ["idle", "focus", "rest", "celebrate"]) {
    if (mood === "idle") continue; // idle keeps the untouched baseline look
    assert.ok(css.includes(`[data-mood="${mood}"]`), `missing [data-mood="${mood}"]`);
  }
  for (const marker of MOOD_RULES.slice(0, 3)) {
    assert.match(ruleBody(css, marker), /filter:\s*[^;]+;/, `${marker} must declare a filter`);
  }
});

test("every mood filter stays in a deliberately low amplitude band", () => {
  const saturations = filterNumbers(css, "saturate");
  const brightnesses = filterNumbers(css, "brightness");
  const contrasts = filterNumbers(css, "contrast");
  const sepias = filterNumbers(css, "sepia");

  assert.ok(saturations.length > 0, "moods must change saturation");
  for (const value of saturations) {
    assert.ok(value >= 0.9 && value <= 1.08, `saturate(${value}) is outside 0.90..1.08`);
  }
  assert.ok(brightnesses.length > 0, "moods must keep the lighting base");
  for (const value of brightnesses) {
    assert.ok(value >= 0.98 && value <= 1.05, `brightness(${value}) is outside 0.98..1.05`);
  }
  for (const value of contrasts) assert.ok(value >= 1 && value <= 1.03, `contrast(${value}) is too strong`);
  for (const value of sepias) assert.ok(value > 0 && value <= 0.08, `sepia(${value}) is too warm`);

  // Focus warms up, rest softens down, celebrate lifts, sleeping dims: no rule crosses over.
  assert.ok(ruleBody(css, `.tomato[data-mood="focus"] .art-image`).includes("saturate(1.04)"));
  assert.ok(ruleBody(css, `.tomato[data-mood="rest"] .art-image`).includes("saturate(0.94)"));
  assert.ok(ruleBody(css, `.tomato[data-mood="celebrate"] .art-image`).includes("brightness(1.03)"));

  // Celebrating must not flash: the warmth is static filter only.
  assert.equal(/@keyframes|animation|transition/.test(css), false, "celebrate must not add motion");
});

test("sleeping composes multiplicatively with the existing pet-depth rule and stays light enough", () => {
  // The ancestor filter owned by App.css: saturate(.82) on .pet-depth, no brightness.
  const depth = ruleBody(appCss, `.pet-window[data-sleeping="true"] .pet-stage .pet-depth`);
  const depthSaturate = filterNumbers(depth, "saturate");
  assert.equal(depthSaturate.length, 1, "App.css sleeping rule is expected to desaturate once");
  assert.equal(/brightness/.test(depth), false, "App.css sleeping rule must not darken the pet");

  const mood = ruleBody(css, `[data-sleeping="true"] .tomato .art-image`);
  const moodSaturate = filterNumbers(mood, "saturate");
  const moodBrightness = filterNumbers(mood, "brightness");
  assert.equal(moodSaturate.length, 1, "the sleeping layer desaturates once");
  assert.equal(moodBrightness.length, 1, "the sleeping layer dims once");

  // filter functions compose as a product, so both layers multiply together.
  const netSaturate = depthSaturate[0] * moodSaturate[0];
  assert.ok(netSaturate >= 0.7 && netSaturate <= 0.8, `combined sleeping saturation ${netSaturate.toFixed(3)} is outside 0.70..0.80`);
  // Brightness only comes from this layer, and stays within one percent of normal.
  const netBrightness = moodBrightness[0];
  assert.ok(netBrightness >= 0.97 && netBrightness <= 1, `combined sleeping brightness ${netBrightness} is outside 0.97..1`);
});

test("the lifted state keeps the drop shadow the raster art already draws", () => {
  const lifted = ruleBody(css, `.pet-stage[data-lifted="true"] .tomato .art-image`);
  assert.ok(lifted.includes(LIFT_DROP_SHADOW), "the lifted rule would otherwise drop the existing shadow");
  assert.ok(artCss.includes(LIFT_DROP_SHADOW), "artCharacters.css still owns the base drop shadow");
  assert.ok(filterNumbers(lifted, "brightness")[0] <= 1.03, "the lifted highlight must stay subtle");
});

test("reduced motion turns the filters back to normal on both paths", () => {
  // .reduce-motion lives on .pet-window; the reset must beat every mood rule above it.
  assert.match(css, /\.pet-window\.reduce-motion[^{}]*\{[^{}]*filter:\s*none/, ".reduce-motion must reset filter to normal");
  assert.match(css, /\.pet-window\.reduce-motion[^{}]*\.pet-stage\[data-lifted="true"\][^{}]*\{/, "the lifted rule needs its own reduced-motion reset");

  const mediaStart = css.indexOf("@media (prefers-reduced-motion: reduce)");
  assert.ok(mediaStart >= 0, "missing the prefers-reduced-motion block");
  const media = css.slice(mediaStart);
  assert.ok(media.includes("filter: none"), "prefers-reduced-motion must reset the filters");
  for (const marker of MOOD_RULES) assert.ok(media.includes(marker), `prefers-reduced-motion must cancel ${marker}`);

  // Order matters: the resets come after every mood declaration.
  assert.ok(css.indexOf("filter: none") > css.indexOf(`[data-lifted="true"] .tomato .art-image`), "resets must follow the mood rules");
});

test("the layer stays decorative: no external assets, no animation, no layout changes", () => {
  for (const forbidden of ["url(", "@import", "http://", "https://", "assets/", ".png", ".jpg", ".jpeg", ".gif"]) {
    assert.equal(css.includes(forbidden), false, `unexpected ${forbidden} in characterMood.css`);
  }
  for (const forbidden of ["@keyframes", "animation", "transition", "!important", "display:", "width:", "height:", "margin:", "padding:", "position: fixed", "zoom:"]) {
    assert.equal(css.includes(forbidden), false, `unexpected ${forbidden} in characterMood.css`);
  }
  // The settings glow is an overlay pseudo element, not a new box.
  assert.ok(css.includes(".character-art::before"), "missing the settings card glow rule");
  assert.match(css, /var\(--character-glow,\s*rgba\(/, "the glow must keep a --character-glow fallback");
});

test("the settings card adopts its own palette without touching aria or click behaviour", () => {
  assert.ok(settings.includes(`import { paletteVars } from "./characterPalette";`), "SettingsPanel must import paletteVars");
  assert.ok(settings.includes("style={paletteVars(item.id) as React.CSSProperties}"), "the card art must receive the palette vars");
  assert.equal((settings.match(/paletteVars\(/g) ?? []).length, 1, "paletteVars is wired exactly once (minimal change)");

  for (const required of [
    `className="character-art reduce-motion"`,
    "data-palette={item.id}",
    `<div className="character-grid" role="group" aria-label="选择桌宠角色">`,
    "aria-pressed={draft.character === item.id}",
    `onClick={() => update("character", item.id)}`,
    `<PetFeatures character={item.id} />`,
  ]) {
    assert.ok(settings.includes(required), `missing unchanged structure: ${required}`);
  }
});

test("characterMood.css parses with postcss and the glow reads the injected variables", async t => {
  let postcss;
  try {
    postcss = await import("postcss");
  } catch {
    t.skip("postcss is not installed; parse check skipped");
    return;
  }
  const parse = postcss.parse ?? postcss.default.parse;
  const root = parse(css, { from: "src/characterMood.css" });

  let reducedMotionReset = false;
  let mediaReset = false;
  let glowUsesVars = false;
  root.walkRules(rule => {
    const resetsFilter = rule.nodes?.some(node => node.type === "decl" && node.prop === "filter" && node.value === "none");
    if (resetsFilter && rule.selector.includes(".reduce-motion")) reducedMotionReset = true;
  });
  root.walkAtRules(atRule => {
    if (atRule.name !== "media" || !/prefers-reduced-motion:\s*reduce/.test(atRule.params)) return;
    mediaReset = atRule.nodes?.some(node => node.type === "rule" && node.nodes?.some(decl => decl.type === "decl" && decl.prop === "filter" && decl.value === "none"));
  });
  root.walkRules(rule => {
    if (!rule.selector.includes(".character-art::before")) return;
    const background = rule.nodes?.find(node => node.type === "decl" && node.prop === "background");
    const value = background?.value ?? "";
    if (value.includes("var(--character-glow,") && value.includes("var(--character-accent,")) glowUsesVars = true;
  });
  root.walkDecls(decl => {
    assert.equal(decl.value.includes("url("), false, `unexpected url() in ${decl.prop}`);
  });

  assert.ok(reducedMotionReset, "postcss must see a .reduce-motion rule that resets the filters");
  assert.ok(mediaReset, "postcss must see a prefers-reduced-motion rule that resets the filters");
  assert.ok(glowUsesVars, "the settings glow must read --character-glow / --character-accent");
});
