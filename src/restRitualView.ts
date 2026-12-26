/**
 * Presentation state for the rest ritual panel.
 *
 * A pure projection of the ritual state machine: it reads no clock, timer,
 * DOM, storage, settings or Tauri API, and it never mutates the state it is
 * given. The caller owns the ticking and rebuilds this view after every
 * transition from ./restRitual.ts. Every user-visible string comes from the
 * registered restRitualLines table in ./lines.ts; durations and step order are
 * reused from the state machine instead of being re-declared here.
 */
import type { RestRitualState, RestRitualStatus } from "./restRitual.ts";
import {
  REST_RITUAL_STEPS,
  REST_RITUAL_TOTAL_SECONDS,
  currentRestRitualStep,
  restRitualElapsedSeconds,
} from "./restRitual.ts";
import { restRitualLines } from "./lines.ts";

export type RestRitualView = {
  title: string;
  subtitle: string;
  disclaimer: string;
  discomfort: string;
  stepIndex: number;
  stepCount: number;
  stepTitle: string;
  stepGuidance: string;
  elapsedSeconds: number;
  totalSeconds: number;
  progress: number;
  status: RestRitualStatus;
  outcomeTitle: string | null;
  outcomeMessage: string | null;
  actions: { skipStep: string; finishEarly: string; restart: string; done: string };
  stepDoneHint: string;
};

/**
 * Non-running rituals have no current step, so the view keeps showing the last
 * step's wording instead of an empty block. The panel only renders that block
 * while the ritual is running, but the view stays total for any consumer.
 */
const fallbackStep = REST_RITUAL_STEPS[REST_RITUAL_STEPS.length - 1];

function clampUnit(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampIndex(value: number, count: number): number {
  if (count <= 0) return 0;
  if (!Number.isFinite(value)) return 0;
  const index = Math.trunc(value);
  return Math.min(Math.max(0, index), count - 1);
}

/** Builds the panel view for a ritual state without touching the state. */
export function restRitualView(state: RestRitualState): RestRitualView {
  const stepCount = REST_RITUAL_STEPS.length;
  const totalSeconds = REST_RITUAL_TOTAL_SECONDS;
  const rawElapsed = restRitualElapsedSeconds(state);
  // A corrupted state cannot push the progress bar past the ends.
  const elapsedSeconds = Number.isNaN(rawElapsed)
    ? 0
    : Math.min(Math.max(0, rawElapsed), totalSeconds);
  const stepIndex = clampIndex(state.stepIndex, stepCount);
  const step = currentRestRitualStep(state) ?? fallbackStep;

  let outcomeTitle: string | null = null;
  let outcomeMessage: string | null = null;
  if (state.status === "completed") {
    outcomeTitle = restRitualLines.completedTitle;
    outcomeMessage = restRitualLines.completedMessage;
  } else if (state.status === "ended") {
    outcomeTitle = restRitualLines.endedTitle;
    outcomeMessage = restRitualLines.endedMessage;
  }

  return {
    title: restRitualLines.title,
    subtitle: restRitualLines.subtitle,
    disclaimer: restRitualLines.disclaimer,
    discomfort: restRitualLines.discomfort,
    stepIndex,
    stepCount,
    stepTitle: step.title,
    stepGuidance: step.guidance,
    elapsedSeconds,
    totalSeconds,
    progress: totalSeconds > 0 ? clampUnit(elapsedSeconds / totalSeconds) : 0,
    status: state.status,
    outcomeTitle,
    outcomeMessage,
    actions: {
      skipStep: restRitualLines.actions.skipStep,
      finishEarly: restRitualLines.actions.finishEarly,
      restart: restRitualLines.actions.restart,
      done: restRitualLines.actions.done,
    },
    stepDoneHint: restRitualLines.stepDone,
  };
}
