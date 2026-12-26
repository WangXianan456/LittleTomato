/**
 * Per-character interface palette for the desktop pet (Wave B: character
 * accent light and grounding).
 *
 * A pure lookup table plus a safe fallback: no clock, DOM, storage, network or
 * desktop-bridge access, so the module is importable from tests, workers and
 * any non-browser context. Unknown ids resolve to the tomato palette, which
 * keeps every injected custom property populated.
 *
 * Values are plain `#rrggbb` / `rgba()` strings, ready to be spread into React
 * style custom properties on the pet stage.
 */
import type { CharacterId } from "./characters.ts";

export type CharacterPalette = {
  accent: string;
  glow: string;
  shadow: string;
};

export type CharacterPaletteVars = {
  "--character-accent": string;
  "--character-glow": string;
  "--character-shadow": string;
};

/** Unknown ids fall back to the brand default: the tomato buddy. */
const FALLBACK_ID = "tomato" as const;

/**
 * Warm, low-saturation accents that stay inside the existing cream / terracotta
 * art direction. `glow` is the translucent halo light, `shadow` is the tinted
 * ground contact shadow; both stay darker and softer than the accent.
 */
const PALETTES = {
  // Core trio: warm red, peach and sprout green.
  tomato: { accent: "#e95449", glow: "rgba(255, 158, 128, 0.32)", shadow: "rgba(105, 53, 42, 0.28)" },
  peach: { accent: "#f295a8", glow: "rgba(255, 190, 193, 0.30)", shadow: "rgba(140, 81, 110, 0.26)" },
  sprout: { accent: "#8cbb90", glow: "rgba(190, 224, 168, 0.30)", shadow: "rgba(73, 121, 88, 0.26)" },
  // Soft everyday companions: sky, cream cat and a little lightning spark.
  cloud: { accent: "#a7c9e7", glow: "rgba(206, 233, 247, 0.34)", shadow: "rgba(107, 141, 162, 0.24)" },
  cat: { accent: "#e2be89", glow: "rgba(255, 236, 204, 0.32)", shadow: "rgba(141, 114, 85, 0.26)" },
  spark: { accent: "#e0a93b", glow: "rgba(255, 226, 150, 0.32)", shadow: "rgba(160, 112, 40, 0.26)" },
  // Illustrated originals: pocket, forest, star, mint bunny and acorn.
  pocket: { accent: "#cf8f66", glow: "rgba(255, 207, 170, 0.30)", shadow: "rgba(150, 96, 64, 0.26)" },
  moss: { accent: "#8aa77c", glow: "rgba(212, 232, 194, 0.30)", shadow: "rgba(69, 94, 66, 0.28)" },
  star: { accent: "#e7c264", glow: "rgba(255, 238, 176, 0.32)", shadow: "rgba(150, 120, 55, 0.26)" },
  mochi: { accent: "#a8c9b2", glow: "rgba(212, 240, 219, 0.30)", shadow: "rgba(95, 128, 110, 0.24)" },
  acorn: { accent: "#b98a55", glow: "rgba(240, 210, 165, 0.30)", shadow: "rgba(126, 90, 56, 0.28)" },
  // Sea, sky, night and honey tones.
  coral: { accent: "#e98a72", glow: "rgba(255, 194, 172, 0.30)", shadow: "rgba(160, 90, 76, 0.26)" },
  kite: { accent: "#cfa36a", glow: "rgba(255, 224, 177, 0.30)", shadow: "rgba(148, 110, 70, 0.26)" },
  moon: { accent: "#9a94bf", glow: "rgba(223, 219, 244, 0.28)", shadow: "rgba(84, 79, 110, 0.28)" },
  honey: { accent: "#d9a45e", glow: "rgba(255, 224, 168, 0.32)", shadow: "rgba(150, 108, 62, 0.26)" },
  // Cartoon friends keep their iconic hue, still muted to match the room.
  pikachu: { accent: "#f2c744", glow: "rgba(255, 241, 170, 0.34)", shadow: "rgba(168, 128, 45, 0.26)" },
  doraemon: { accent: "#6fa6db", glow: "rgba(190, 226, 250, 0.32)", shadow: "rgba(70, 112, 158, 0.26)" },
  totoro: { accent: "#8fa08c", glow: "rgba(216, 228, 210, 0.28)", shadow: "rgba(80, 94, 78, 0.28)" },
  kirby: { accent: "#ef9dbb", glow: "rgba(255, 206, 219, 0.32)", shadow: "rgba(166, 96, 122, 0.24)" },
  hello_kitty: { accent: "#e6a0ac", glow: "rgba(255, 214, 216, 0.30)", shadow: "rgba(160, 96, 104, 0.24)" },
  shinchan: { accent: "#d9a14f", glow: "rgba(255, 224, 178, 0.32)", shadow: "rgba(150, 100, 52, 0.26)" },
  spongebob: { accent: "#e4c96b", glow: "rgba(255, 244, 190, 0.32)", shadow: "rgba(156, 133, 62, 0.26)" },
  cinnamoroll: { accent: "#bcd6ea", glow: "rgba(234, 245, 252, 0.34)", shadow: "rgba(112, 141, 166, 0.22)" },
  kuromi: { accent: "#a292c4", glow: "rgba(227, 219, 242, 0.28)", shadow: "rgba(90, 78, 116, 0.28)" },
  pooh: { accent: "#ddaf62", glow: "rgba(255, 231, 178, 0.32)", shadow: "rgba(154, 112, 55, 0.26)" },
} as const satisfies Record<CharacterId, CharacterPalette>;

/** Resolve any runtime value to a registered palette key without throwing. */
function resolveId(id: string): CharacterId {
  return Object.prototype.hasOwnProperty.call(PALETTES, id) ? (id as CharacterId) : FALLBACK_ID;
}

/**
 * Palette for one character id. Always returns a fresh object, so callers may
 * mutate their copy without leaking into the table or later calls.
 */
export function characterPalette(id: string): CharacterPalette {
  const entry = PALETTES[resolveId(id)];
  return { accent: entry.accent, glow: entry.glow, shadow: entry.shadow };
}

/** Palette expressed as the custom properties consumed by characterAura.css. */
export function paletteVars(id: string): CharacterPaletteVars {
  const palette = characterPalette(id);
  return {
    "--character-accent": palette.accent,
    "--character-glow": palette.glow,
    "--character-shadow": palette.shadow,
  };
}
