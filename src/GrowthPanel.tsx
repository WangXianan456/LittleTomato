import { useId } from "react";
import { MAX_ENERGY, MIN_ENERGY } from "./growth.ts";
import { growthUiLines, restRitualLines } from "./lines.ts";
import type { GrowthView } from "./growthView.ts";
import "./growthPanel.css";

/**
 * 成长小院面板（受控展示组件）。
 *
 * 数据由父组件从 growthView(state) 取好后原样传入；组件不读时钟、不访问存储、
 * 不调用 Tauri invoke。所有用户可见文案都取自 lines.ts 已登记的表。
 */
export default function GrowthPanel({ view, onClose, headingId: providedHeadingId }: { view: GrowthView; onClose?: () => void; headingId?: string }) {
  const generatedHeadingId = useId();
  const headingId = providedHeadingId ?? generatedHeadingId;
  const progress = Number.isFinite(view.progress) ? Math.min(1, Math.max(0, view.progress)) : 0;
  const progressPercent = Math.round(progress * 100);
  const energy = Number.isFinite(view.energy) ? Math.min(MAX_ENERGY, Math.max(MIN_ENERGY, view.energy)) : MIN_ENERGY;
  const energyPercent = Math.round((energy / MAX_ENERGY) * 100);

  return <section className="growth-panel" data-needs-rest={view.needsRest ? "true" : "false"} aria-labelledby={headingId}>
    <header className="growth-panel-header">
      <div className="growth-panel-heading">
        <h2 id={headingId}>{growthUiLines.title}</h2>
        <p className="growth-panel-subtitle">{growthUiLines.subtitle}</p>
      </div>
      {onClose === undefined ? null : <button type="button" className="growth-panel-close" onClick={onClose}>{restRitualLines.actions.done}</button>}
    </header>
    <div className="growth-stage-card">
      <div className="growth-stage-heading">
        <span className="growth-stage-label">{view.stageLabel}</span>
        {view.nextStageLabel === null ? null : <span className="growth-next-stage"><span aria-hidden="true">→</span>{view.nextStageLabel}</span>}
      </div>
      <p className="growth-stage-note">{view.stageNote}</p>
    </div>
    <div className="growth-meters">
      <div className="growth-meter">
        <div className="growth-meter-heading"><span>{view.growthLabel}</span><span className="growth-meter-value">{`${progressPercent}%`}</span></div>
        <div className="growth-meter-track" role="progressbar" aria-label={view.growthLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent} aria-valuetext={`${progressPercent}%`}>
          <span className="growth-meter-fill growth-meter-fill-growth" style={{ width: `${progressPercent}%` }} aria-hidden="true" />
        </div>
      </div>
      <div className="growth-meter">
        <div className="growth-meter-heading"><span>{view.energyLabel}</span><span className="growth-meter-value">{`${energy} / ${MAX_ENERGY}`}</span></div>
        <div className="growth-meter-track" role="progressbar" aria-label={view.energyLabel} aria-valuemin={MIN_ENERGY} aria-valuemax={MAX_ENERGY} aria-valuenow={energy} aria-valuetext={`${energy} / ${MAX_ENERGY}`}>
          <span className="growth-meter-fill growth-meter-fill-energy" style={{ width: `${energyPercent}%` }} aria-hidden="true" />
        </div>
      </div>
    </div>
    <p className="growth-energy-note">{view.energyNote}</p>
  </section>;
}
