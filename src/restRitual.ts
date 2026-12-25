/**
 * A short guided rest ritual: a pure, skippable, failure-free state machine.
 *
 * Every step can be skipped and the ritual can be ended early. Outcomes are
 * limited to "completed" and "ended"; there is no failed or error state. The
 * module never reads the clock, timers, DOM, storage, or any Pomodoro,
 * reminder or growth state. Callers pass elapsed seconds to tickRestRitual.
 */
import { restRitualLines } from "./lines.ts";

/** Stable ids of the four fixed steps, in their fixed order. */
export type RestRitualStepId = keyof typeof restRitualLines.steps;

/** One step of the ritual. Durations and wording are product drafts. */
export type RestRitualStep = {
  readonly id: RestRitualStepId;
  readonly durationSeconds: number;
  readonly title: string;
  readonly guidance: string;
};

/**
 * Fixed order: 20-20-20 look-away, breathing, stretching, then water.
 * Every word shown to the user comes from the registered restRitualLines.
 */
export const REST_RITUAL_STEPS: readonly RestRitualStep[] = [
  {
    id: "lookAway",
    durationSeconds: 20,
    title: restRitualLines.steps.lookAway.title,
    guidance: restRitualLines.steps.lookAway.guidance,
  },
  {
    id: "breathe",
    durationSeconds: 20,
    title: restRitualLines.steps.breathe.title,
    guidance: restRitualLines.steps.breathe.guidance,
  },
  {
    id: "stretch",
    durationSeconds: 20,
    title: restRitualLines.steps.stretch.title,
    guidance: restRitualLines.steps.stretch.guidance,
  },
  {
    id: "water",
    durationSeconds: 20,
    title: restRitualLines.steps.water.title,
    guidance: restRitualLines.steps.water.guidance,
  },
];

/** Planned length of the whole ritual in seconds. */
export const REST_RITUAL_TOTAL_SECONDS = REST_RITUAL_STEPS.reduce(
  (total, step) => total + step.durationSeconds,
  0,
);

/**
 * Lifecycle of a ritual. "completed" and "ended" are both neutral endings;
 * there is deliberately no "failed" or "error" state.
 */
export type RestRitualStatus = "running" | "completed" | "ended";

/** A neutral ending. Skipping the last step also completes normally. */
export type RestRitualOutcome = Exclude<RestRitualStatus, "running">;

export type RestRitualState = {
  readonly status: RestRitualStatus;
  /** Index into REST_RITUAL_STEPS; equals the step count once completed. */
  readonly stepIndex: number;
  /** Whole seconds left in the current step. */
  readonly stepRemainingSeconds: number;
  /** Whole seconds left in the whole ritual. */
  readonly totalRemainingSeconds: number;
  /** Steps the user skipped, in skip order. */
  readonly skippedStepIds: readonly RestRitualStepId[];
};

/** Fresh state for a new ritual; call again to restart at any time. */
export function startRestRitual(): RestRitualState {
  const first = REST_RITUAL_STEPS[0];
  return {
    status: "running",
    stepIndex: 0,
    stepRemainingSeconds: first.durationSeconds,
    totalRemainingSeconds: REST_RITUAL_TOTAL_SECONDS,
    skippedStepIds: [],
  };
}

/** The step the user is on, or null after the ritual has finished. */
export function currentRestRitualStep(state: RestRitualState): RestRitualStep | null {
  if (state.status !== "running") return null;
  return REST_RITUAL_STEPS[state.stepIndex] ?? null;
}

/** Seconds of the ritual timeline already passed, including skipped steps. */
export function restRitualElapsedSeconds(state: RestRitualState): number {
  return REST_RITUAL_TOTAL_SECONDS - state.totalRemainingSeconds;
}

/**
 * Advance a running ritual by a number of elapsed seconds.
 *
 * Only positive seconds move the state; fractions are floored to whole
 * seconds. Zero, negative values, NaN and +/-Infinity are ignored and return
 * the same state. Overflow at a step boundary carries into the following
 * step, and reaching or passing the total duration completes the ritual.
 * Completed and ended states never change again.
 */
export function tickRestRitual(state: RestRitualState, seconds: number): RestRitualState {
  const delta = Math.floor(seconds);
  if (state.status !== "running" || !Number.isFinite(seconds) || delta <= 0) return state;

  if (delta >= state.totalRemainingSeconds) {
    return {
      ...state,
      status: "completed",
      stepIndex: REST_RITUAL_STEPS.length,
      stepRemainingSeconds: 0,
      totalRemainingSeconds: 0,
    };
  }

  let left = delta;
  let stepIndex = state.stepIndex;
  let stepRemainingSeconds = state.stepRemainingSeconds;
  while (left >= stepRemainingSeconds && stepIndex < REST_RITUAL_STEPS.length - 1) {
    left -= stepRemainingSeconds;
    stepIndex += 1;
    stepRemainingSeconds = REST_RITUAL_STEPS[stepIndex].durationSeconds;
  }

  return {
    ...state,
    stepIndex,
    stepRemainingSeconds: stepRemainingSeconds - left,
    totalRemainingSeconds: state.totalRemainingSeconds - delta,
  };
}

/**
 * Skip the current step. The next step starts immediately with its full
 * duration. Skipping the last step completes the ritual normally, without a
 * failure state. Skipping a finished ritual is a no-op.
 */
export function skipRestRitualStep(state: RestRitualState): RestRitualState {
  if (state.status !== "running") return state;
  const step = REST_RITUAL_STEPS[state.stepIndex];
  if (!step) return state;

  const skippedStepIds = [...state.skippedStepIds, step.id];
  if (state.stepIndex === REST_RITUAL_STEPS.length - 1) {
    return {
      ...state,
      status: "completed",
      stepIndex: REST_RITUAL_STEPS.length,
      stepRemainingSeconds: 0,
      totalRemainingSeconds: 0,
      skippedStepIds,
    };
  }

  return {
    ...state,
    stepIndex: state.stepIndex + 1,
    stepRemainingSeconds: REST_RITUAL_STEPS[state.stepIndex + 1].durationSeconds,
    totalRemainingSeconds: state.totalRemainingSeconds - state.stepRemainingSeconds,
    skippedStepIds,
  };
}

/**
 * Stop a running ritual. "ended" is the neutral early stop and keeps the
 * cursor where it was; "completed" closes the ritual as finished. Both are
 * neutral results, never failures. Calling it on a finished state is a no-op.
 */
export function finishRestRitual(
  state: RestRitualState,
  outcome: RestRitualOutcome = "ended",
): RestRitualState {
  if (state.status !== "running") return state;
  if (outcome === "completed") {
    return {
      ...state,
      status: "completed",
      stepIndex: REST_RITUAL_STEPS.length,
      stepRemainingSeconds: 0,
      totalRemainingSeconds: 0,
    };
  }
  return { ...state, status: "ended" };
}
