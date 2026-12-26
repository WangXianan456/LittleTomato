/**
 * Growth accent layer (controlled).
 *
 * Rendering only: the parent turns a GrowthState into a prepared GrowthAccent with
 * ./growthAccentModel.ts and passes it down. The layer draws the stage's little
 * decoration at the pet's feet (sprout, leaf, flower or fruit) with inline SVG, so
 * growth stays visible without opening any settings panel.
 *
 * Contract:
 * - It never reads growth state, storage, the clock or Tauri APIs itself.
 * - It holds no user-visible copy: the layer is decorative, hidden from assistive
 *   technology with aria-hidden, and the stage name lives in the registered table.
 * - `reducedMotion` turns off the idle sway animation; geometry stays readable because
 *   the opening amount is a static transform, not an animation.
 * - `count`/`scale`/`progress` are re-clamped here as well, so a damaged accent cannot
 *   produce extra nodes, oversized shapes or out-of-range geometry.
 */
import type { CSSProperties } from "react";
import type { GrowthAccent, GrowthAccentKind } from "./growthAccentModel.ts";
import "./growthAccents.css";

/** Smallest/largest number of decorations drawn at the feet. */
const MIN_VISIBLE_COUNT = 1;
const MAX_VISIBLE_COUNT = 3;

/** Smallest/largest overall decoration scale. */
const MIN_VISIBLE_SCALE = 0.6;
const MAX_VISIBLE_SCALE = 1;

/** Clamp into 0..1; non-finite values read as 0. */
function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Integer decoration count clamped into 1..3; non-finite values fall back to one. */
function safeCount(value: number): number {
  if (!Number.isFinite(value)) return MIN_VISIBLE_COUNT;
  return Math.min(MAX_VISIBLE_COUNT, Math.max(MIN_VISIBLE_COUNT, Math.round(value)));
}

/** Overall scale clamped into 0.6..1; non-finite values fall back to the smallest scale. */
function safeScale(value: number): number {
  if (!Number.isFinite(value)) return MIN_VISIBLE_SCALE;
  return Math.min(MAX_VISIBLE_SCALE, Math.max(MIN_VISIBLE_SCALE, value));
}

/**
 * How far a shape opens up: 0.55 at the very start of a stage, 1 once the next
 * threshold is reached. Fed to the SVG groups as a scale (leaf/flower) and exposed
 * as `--growth-open` so CSS can fade highlights with the same value.
 */
function openAmount(progress: number): number {
  return 0.55 + 0.45 * clampUnit(progress);
}

/** Soft contact shadow so the decoration reads as planted at the feet, not floating. */
function GroundShadow({ cy, rx }: { cy: number; rx: number }) {
  return <ellipse className="ga-ground" cx="12" cy={cy} rx={rx} ry="1.3" />;
}

/** Sprout: a short stem with two leaves that spread wider as the stage fills up. */
function SproutShape({ open }: { open: number }) {
  const spread = 10 + 20 * open;
  return <>
    <GroundShadow cy={23} rx={5.4} />
    <path className="ga-stem" d="M12 22V17" />
    <g transform={`translate(12 17) rotate(${-spread})`}>
      <path className="ga-leaf" d="M0 0 C -5.4 -1.4 -7.6 -5.6 -6.4 -8.8 C -1.2 -7 0 -3.2 0 0 Z" />
    </g>
    <g transform={`translate(12 17) rotate(${spread})`}>
      <path className="ga-leaf" d="M0 0 C 5.4 -1.4 7.6 -5.6 6.4 -8.8 C 1.2 -7 0 -3.2 0 0 Z" />
    </g>
  </>;
}

/** Leaf: one opened leaf on a stem; progress tilts it further open. */
function LeafShape({ open }: { open: number }) {
  const tilt = -12 + 20 * open;
  return <>
    <GroundShadow cy={23} rx={5.4} />
    <path className="ga-stem" d="M12 22V15.6" />
    <g transform={`translate(12 15.6) rotate(${tilt})`}>
      <path className="ga-leaf" d="M0 0 C -7.4 -3.2 -8.4 -11.6 0 -16.4 C 8.4 -11.6 7.4 -3.2 0 0 Z" />
      <path className="ga-leaf-line" d="M0 -1.6 V -13.4" />
    </g>
  </>;
}

/** Flower: five petals that open outward (the petal group scales with progress). */
function FlowerShape({ open }: { open: number }) {
  const petal = 0.6 + 0.4 * open;
  return <>
    <GroundShadow cy={23} rx={5.4} />
    <path className="ga-stem" d="M12 22V13.8" />
    <g transform="translate(12 11)">
      <g transform={`scale(${petal})`}>
        {[0, 72, 144, 216, 288].map(angle => (
          <g key={angle} transform={`rotate(${angle})`}>
            <ellipse className="ga-petal" cx="0" cy="-5.4" rx="3.1" ry="4.4" />
          </g>
        ))}
      </g>
      <circle className="ga-heart" r="2.6" />
    </g>
  </>;
}

/** Fruit: a small tomato-coloured berry with a green calyx; progress drives its shine. */
function FruitShape() {
  return <>
    <GroundShadow cy={21.4} rx={6} />
    <path className="ga-stem" d="M12 8.4V4.6" />
    <g transform="translate(12 14)">
      <circle className="ga-fruit" r="6.4" />
      <ellipse className="ga-shine" cx="-2.2" cy="-2.6" rx="1.9" ry="1.4" transform="rotate(-28 -2.2 -2.6)" />
      <path className="ga-calyx" d="M0 -5.4 C -2 -6.2 -3.6 -4.8 -3 -3.4 C -1.4 -3.8 0 -4.6 0 -5.4 Z" />
      <path className="ga-calyx" d="M0 -5.4 C 2 -6.2 3.6 -4.8 3 -3.4 C 1.4 -3.8 0 -4.6 0 -5.4 Z" />
    </g>
  </>;
}

/** Pick the inline SVG body for the accent kind; unknown kinds fall back to the sprout. */
function accentShape(kind: GrowthAccentKind, open: number) {
  switch (kind) {
    case "leaf":
      return <LeafShape open={open} />;
    case "flower":
      return <FlowerShape open={open} />;
    case "fruit":
      return <FruitShape />;
    case "sprout":
    default:
      return <SproutShape open={open} />;
  }
}

export default function GrowthAccents({ accent, reducedMotion }: { accent: GrowthAccent; reducedMotion: boolean }) {
  const count = safeCount(accent.count);
  const open = openAmount(accent.progress);
  const scale = safeScale(accent.scale);
  const kind: GrowthAccentKind = accent.kind;
  const layerClass = `growth-accents${reducedMotion ? " is-reduced-motion" : ""}`;
  const layerStyle = { "--growth-open": open, "--growth-scale": scale } as CSSProperties;

  return (
    <span className={layerClass} data-stage={accent.stage} data-kind={kind} style={layerStyle} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className="growth-accent" data-index={index}>
          <svg viewBox="0 0 24 24" overflow="visible" focusable={false}>
            {accentShape(kind, open)}
          </svg>
        </span>
      ))}
    </span>
  );
}
