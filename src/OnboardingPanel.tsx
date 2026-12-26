import { useEffect, useId, useRef } from "react";
import { onboardingUiLines } from "./lines.ts";
import type { OnboardingView } from "./onboardingView.ts";
import "./onboardingPanel.css";

/**
 * Controlled first-run onboarding card.
 *
 * All visible copy comes from `view`, which `onboardingView.ts` builds out of
 * `onboardingUiLines`; the component owns no wording and no persistence. It
 * only wires the card chrome, focus handling and the four callbacks so hosts
 * decide what "next", "skip", "accept" and "decline" mean.
 */
export default function OnboardingPanel({ view, onPrimary, onSecondary, onAccept, onDecline, onEscape }: {
  view: OnboardingView;
  onPrimary: () => void;
  onSecondary: () => void;
  onAccept: () => void;
  onDecline: () => void;
  /** Escape without side effects: hosts should retract the card for this launch only. */
  onEscape?: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const primaryButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    primaryButton.current?.focus();
    return () => previous?.focus();
  }, []);

  const isStep = view.kind === "step";
  const title = isStep ? view.title : view.question;
  const primaryLabel = isStep ? view.primaryLabel : view.acceptLabel;
  const secondaryLabel = isStep ? view.secondaryLabel : view.declineLabel;
  const primaryAction = isStep ? onPrimary : onAccept;
  const secondaryAction = isStep ? onSecondary : onDecline;
  // Escape is a modal-close gesture: when the host provides `onEscape` it only
  // hides the card for this launch, so a stray key press cannot permanently
  // skip the walkthrough or record a "declined" answer.
  const escapeAction = onEscape ?? secondaryAction;
  /** Escape must also work when focus falls back to the page body. */
  const escapeRef = useRef(escapeAction);
  useEffect(() => { escapeRef.current = escapeAction; }, [escapeAction]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      escapeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return <div className="onboarding-backdrop" data-hit="0" role="presentation">
    <section ref={card} className="onboarding-card" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        escapeAction();
      }
      if (event.key === "Tab") {
        const buttons = Array.from(card.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
        if (buttons.length === 0) return;
        event.preventDefault();
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
      }
    }}>
      {isStep && <div className="onboarding-progress" role="progressbar" aria-label={onboardingUiLines.progressLabel} aria-valuetext={onboardingUiLines.stepOf(view.stepIndex + 1, view.stepCount)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(view.progress * 100)}>
        {Array.from({ length: view.stepCount }, (_, index) => <span key={index} className={`onboarding-progress-dot${index < view.stepIndex ? " is-done" : ""}${index === view.stepIndex ? " is-current" : ""}`} aria-hidden="true" />)}
      </div>}
      <h2 id={titleId}>{title}</h2>
      {isStep && <p>{view.body}</p>}
      <div className="onboarding-card-actions">
        <button type="button" className="onboarding-secondary" onClick={secondaryAction}>{secondaryLabel}</button>
        <button ref={primaryButton} type="button" className="onboarding-primary" onClick={primaryAction}>{primaryLabel}</button>
      </div>
    </section>
  </div>;
}
