/**
 * Presentation model for the first-run onboarding panel (W1-07).
 *
 * This module is pure: it turns a prompt from `onboarding.ts` into the strings
 * and metrics that `OnboardingPanel` renders, takes every user-visible string
 * from `onboardingUiLines`, and never reads the clock, the DOM, storage or SDKs.
 * Hosts own persistence and event dispatch; the panel only renders what is
 * returned here.
 *
 * The three steps weigh the same, so step `i` (zero based) reports
 * `(i + 1) / 3`: the first card shows one third done and the last card shows
 * all three. Skipping stays available on every step.
 */
import type {
  OnboardingAsk,
  OnboardingPrompt,
  OnboardingPromptContext,
  OnboardingState,
  OnboardingStepId,
} from "./onboarding.ts";
import { chooseOnboardingPrompt, onboardingSteps } from "./onboarding.ts";
import { onboardingUiLines } from "./lines.ts";

export type OnboardingStepView = {
  kind: "step";
  /** Zero-based index of the step being shown. */
  stepIndex: number;
  /** Total number of steps, so the panel never has to read the state machine. */
  stepCount: number;
  /** Inclusive progress in 0..1; the last step reports exactly 1. */
  progress: number;
  title: string;
  body: string;
  /** "Start focus" on the last step, "next" on every earlier step. */
  primaryLabel: string;
  /** Always "skip"; skipping stays available on every step. */
  secondaryLabel: string;
};

export type OnboardingAskView = {
  kind: "ask";
  ask: OnboardingAsk;
  question: string;
  acceptLabel: string;
  declineLabel: string;
};

export type OnboardingView = OnboardingStepView | OnboardingAskView;

/**
 * Copy for one step, read from the registered table and returned as a fresh
 * object so callers can never mutate `onboardingUiLines` through this view.
 */
export function onboardingStepCopy(stepId: OnboardingStepId): { title: string; body: string } {
  const copy = onboardingUiLines.steps[stepId];
  return { title: copy.title, body: copy.body };
}

/** Turn one stable prompt from `onboarding.ts` into the view the panel renders. */
export function onboardingView(prompt: OnboardingPrompt): OnboardingView {
  if (prompt.kind === "ask") {
    return {
      kind: "ask",
      ask: prompt.ask,
      question: onboardingUiLines.asks[prompt.ask],
      acceptLabel: onboardingUiLines.actions.accept,
      declineLabel: onboardingUiLines.actions.decline,
    };
  }

  const copy = onboardingStepCopy(prompt.stepId);
  const stepCount = onboardingSteps.length;
  const isLastStep = prompt.stepIndex >= stepCount - 1;
  return {
    kind: "step",
    stepIndex: prompt.stepIndex,
    stepCount,
    progress: (prompt.stepIndex + 1) / stepCount,
    title: copy.title,
    body: copy.body,
    primaryLabel: isLastStep ? onboardingUiLines.actions.startFocus : onboardingUiLines.actions.next,
    secondaryLabel: onboardingUiLines.actions.skip,
  };
}

/**
 * Integration helper: ask `chooseOnboardingPrompt` what may be shown now and
 * return its view, or `null` when nothing is safe.
 *
 * The context is forwarded unchanged, so the prompt rules stay fail closed:
 * pass `{}` only when prompting is known to be safe; omitting it (or passing
 * `null`, or an unknown context) yields `null`, exactly like
 * `chooseOnboardingPrompt`.
 */
export function onboardingViewForState(
  state: OnboardingState,
  context?: OnboardingPromptContext | null,
): OnboardingView | null {
  const prompt = chooseOnboardingPrompt(state, context);
  return prompt === null ? null : onboardingView(prompt);
}
