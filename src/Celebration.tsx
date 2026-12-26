/**
 * Controlled one-time celebration overlay (stage up / first focus).
 *
 * Rendering only: the host decides when a celebration exists and passes the
 * prepared data from ./celebrationMoments.ts, so this component never reads growth
 * state, time, storage or Tauri APIs itself. It is not a dialog: it never takes
 * focus, never traps the keyboard and adds no full-window backdrop, so a
 * celebration can appear while the user keeps focusing without stealing input.
 *
 * All visible copy comes from `celebration` (built out of the registered
 * tables in ./lines.ts) plus `celebrationUiLines.close` for the dismiss button.
 */
import { useEffect, useRef, useState } from "react";
import type { Celebration } from "./celebrationMoments.ts";
import { celebrationUiLines } from "./lines.ts";
import "./celebration.css";

/** Auto-dismiss delay in milliseconds, shared with the tests and host docs. */
export const CELEBRATION_AUTO_DISMISS_MS = 5000;

export default function Celebration({ celebration, reducedMotion, onDone }: {
  celebration: Celebration;
  reducedMotion: boolean;
  onDone: () => void;
}) {
  // The host re-renders on every timer tick and may pass a fresh callback each
  // render; keeping it in a ref means those renders do not restart the timer.
  const onDoneRef = useRef(onDone);
  /** 键盘用户把焦点移进卡片时暂停自动消失，避免 5 秒后焦点掉回 body。 */
  const [focusWithin, setFocusWithin] = useState(false);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  // Mount (or a genuinely new celebration) schedules a single auto-dismiss;
  // unmounting always clears it. A new `kind`/`stage` pair is a new moment,
  // while re-rendering the same celebration keeps the original deadline.
  useEffect(() => {
    if (focusWithin) return undefined;
    const timer = window.setTimeout(() => onDoneRef.current(), CELEBRATION_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [celebration.kind, celebration.stage, focusWithin]);

  return (
    <section
      data-hit="20"
      className={`celebration-card${reducedMotion ? " is-reduced-motion" : ""}`}
      onFocus={() => setFocusWithin(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusWithin(false); }}
    >
      {!reducedMotion && (
        <span className="celebration-confetti" aria-hidden="true">
          <i /><i /><i /><i /><i /><i />
        </span>
      )}
      {/* Only the announcement text lives in the live region: the dismiss button stays
          outside it, so a status region never contains an interactive control. The
          wrapper copies the card's own grid/gap so the visible layout is unchanged. */}
      <div className="celebration-status" role="status" aria-live="polite" aria-atomic="true" style={{ display: "grid", gap: 3 }}>
        <p className="celebration-title">{celebration.title}</p>
        <p className="celebration-body">{celebration.body}</p>
      </div>
      <div className="celebration-actions">
        <button data-hit="12" type="button" className="celebration-close" onClick={onDone}>{celebrationUiLines.close}</button>
      </div>
    </section>
  );
}
