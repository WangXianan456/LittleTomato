/**
 * Controlled rest ritual panel.
 *
 * Rendering only: the parent owns the ritual state machine and the clock and
 * passes a prepared view from ./restRitualView.ts on every render. The panel
 * keeps the keyboard contract of a modal dialog (initial focus on the primary
 * action, Escape, Tab cycling, focus restore) and never reads time, storage or
 * Tauri APIs itself. All visible copy is taken from the view, which in turn
 * reads the registered table in ./lines.ts.
 */
import { useEffect, useId, useRef } from "react";
import type { RestRitualView } from "./restRitualView.ts";
import "./restRitualPanel.css";

export default function RestRitualPanel({ view, reducedMotion, onSkipStep, onFinishEarly, onRestart, onDone }: {
  view: RestRitualView;
  reducedMotion: boolean;
  onSkipStep: () => void;
  onFinishEarly: () => void;
  onRestart: () => void;
  onDone: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  const running = view.status === "running";
  const percent = Math.min(100, Math.max(0, Math.round(view.progress * 100)));
  const stateClass = running ? "is-running" : view.status === "completed" ? "is-completed" : "is-ended";
  /** Escape must work even after focus falls back to the page body. */
  const callbacks = useRef({ running, onFinishEarly, onDone });
  useEffect(() => {
    callbacks.current = { running, onFinishEarly, onDone };
  }, [running, onFinishEarly, onDone]);

  // Hand focus back to whatever opened the dialog once it closes.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => { if (previous && document.contains(previous)) previous.focus(); };
  }, []);

  // Opening the panel and every status change move focus to the primary action,
  // so the dialog always owns the keyboard while step ticks do not steal it.
  useEffect(() => { primary.current?.focus(); }, [running]);

  // Clicking outside the panel leaves focus on the page body, where the
  // element-level handler never sees Escape. A window-level fallback exists
  // only while mounted and mirrors the in-panel behaviour.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (callbacks.current.running) callbacks.current.onFinishEarly();
      else callbacks.current.onDone();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="rest-ritual-backdrop" data-hit="0" role="presentation">
    <section ref={panel} data-hit="20" className={`rest-ritual-panel ${stateClass}${reducedMotion ? " is-reduced-motion" : ""}`}
      role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={subtitleId}
      onKeyDown={event => {
        // Keep Escape inside the dialog: the pet window uses it to collapse.
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (running) onFinishEarly();
          else onDone();
          return;
        }
        if (event.key === "Tab") {
          const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
          if (buttons.length === 0) return;
          event.preventDefault();
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
        }
      }}>
      <div className="rest-ritual-head">
        <h2 className="rest-ritual-title" id={titleId}>{view.title}</h2>
        <p className="rest-ritual-subtitle" id={subtitleId}>{view.subtitle}</p>
      </div>
      {running
        ? <div className="rest-ritual-step" aria-live="polite">
          <div className="rest-ritual-step-body" key={`step-${view.stepIndex}`}>
            <span className="rest-ritual-counter">{view.stepIndex + 1} / {view.stepCount}</span>
            <h3 className="rest-ritual-step-title">{view.stepTitle}</h3>
            <p className="rest-ritual-guidance">{view.stepGuidance}</p>
          </div>
        </div>
        : <div className="rest-ritual-outcome" aria-live="polite">
          {view.outcomeTitle && <h3 className="rest-ritual-outcome-title">{view.outcomeTitle}</h3>}
          {view.outcomeMessage && <p className="rest-ritual-outcome-message">{view.outcomeMessage}</p>}
        </div>}
      <div className="rest-ritual-progress" role="progressbar" aria-labelledby={titleId} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percent}%`}>
        <span className="rest-ritual-progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <div className="rest-ritual-actions">
        {running
          ? <>
            <button ref={primary} data-hit="12" type="button" className="rest-ritual-primary" onClick={onSkipStep}>{view.actions.skipStep}</button>
            <button data-hit="12" type="button" className="rest-ritual-quiet" onClick={onFinishEarly}>{view.actions.finishEarly}</button>
          </>
          : <>
            <button data-hit="12" type="button" className="rest-ritual-quiet" onClick={onRestart}>{view.actions.restart}</button>
            <button ref={primary} data-hit="12" type="button" className="rest-ritual-primary" onClick={onDone}>{view.actions.done}</button>
          </>}
      </div>
      <p className="rest-ritual-note">{view.disclaimer}<br />{view.discomfort}</p>
    </section>
    </div>
  );
}
