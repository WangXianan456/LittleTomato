/**
 * Growth summary card on the settings "Stats" tab (Wave C, controlled).
 *
 * The parent reads the growth snapshot and calls ./growthStats.ts; this component only
 * renders the prepared data. It never reads storage, the clock or Tauri APIs.
 *
 * All user-visible copy comes from registered tables in ./lines.ts:
 * - card title / subtitle / stage names and notes / energy labels and notes: growthUiLines;
 * - the two counter labels reuse the registered short words reminderActionLines.focus/rest,
 *   because growthUiLines has no count labels yet; no new copy is invented here.
 *
 * The energy meter is a real progressbar with aria-valuetext, and values are re-clamped
 * defensively so a damaged snapshot can never render an out-of-range bar.
 */
import { useId } from "react";
import { MAX_ENERGY, MIN_ENERGY } from "./growth.ts";
import { growthUiLines, reminderActionLines } from "./lines.ts";
import type { GrowthStats } from "./growthStats.ts";
import "./growthStats.css";

/** Clamp a possibly damaged number into the model range; NaN falls back to the lower bound. */
function safeEnergy(value: number): number {
  if (!Number.isFinite(value)) return MIN_ENERGY;
  return Math.min(MAX_ENERGY, Math.max(MIN_ENERGY, value));
}

/** Non-negative display integer; damaged values read as 0. */
function safeNumber(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

export default function GrowthStatsCard({ stats }: { stats: GrowthStats }) {
  const headingId = useId();
  const energy = safeEnergy(stats.energy);
  const energyPercent = Math.round((energy / MAX_ENERGY) * 100);
  const energyText = `${Math.round(energy)} / ${MAX_ENERGY}`;

  return <section className="growth-stats-card" data-needs-rest={stats.needsRest ? "true" : "false"} aria-labelledby={headingId}>
    <header className="growth-stats-heading">
      <div className="growth-stats-heading-text">
        <h3 id={headingId}>{growthUiLines.title}</h3>
        <p className="growth-stats-subtitle">{growthUiLines.subtitle}</p>
      </div>
      <span className="growth-stats-stage">{stats.stageLabel}</span>
    </header>
    <p className="growth-stats-note">{stats.stageNote}</p>
    <div className="growth-stats-counts">
      <span className="growth-stats-count">
        <strong>{safeNumber(stats.focusCount)}</strong>
        <small>{reminderActionLines.focus}</small>
      </span>
      <span className="growth-stats-count">
        <strong>{safeNumber(stats.breakCount)}</strong>
        <small>{reminderActionLines.rest}</small>
      </span>
      <span className="growth-stats-count">
        <strong>{safeNumber(stats.growth)}</strong>
        <small>{stats.labels.growth}</small>
      </span>
    </div>
    <div className="growth-stats-energy">
      <div className="growth-stats-energy-heading">
        <span>{stats.labels.energy}</span>
        <span className="growth-stats-energy-value">{energyText}</span>
      </div>
      <div
        className="growth-stats-energy-track"
        role="progressbar"
        aria-label={stats.labels.energy}
        aria-valuemin={MIN_ENERGY}
        aria-valuemax={MAX_ENERGY}
        aria-valuenow={Math.round(energy)}
        aria-valuetext={energyText}
      >
        <span className="growth-stats-energy-fill" style={{ width: `${energyPercent}%` }} aria-hidden="true" />
      </div>
    </div>
    <p className="growth-stats-gentle">{stats.needsRest ? growthUiLines.energyLow : growthUiLines.energyFull}</p>
  </section>;
}
