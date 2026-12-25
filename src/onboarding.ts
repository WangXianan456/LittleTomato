/**
 * W1-07 first-run onboarding and delayed-ask state machine.
 *
 * The module is pure: no UI, storage, timers, DOM or SDK access lives here.
 * Callers drive it with `reduceOnboarding` and ask it what to show with
 * `chooseOnboardingPrompt`. All time is injected: `focus_completed.nowMs`
 * records the first finished focus, and `OnboardingPromptContext.nowMs`
 * checks how old that finish is.
 *
 * Lifecycle:
 * - `launch` is written by the host once per real app start. The first one
 *   moves `not_started` to `in_progress`; later launches only add to the
 *   count and never re-open a finished walkthrough.
 * - `advance` completes the current step, `skip_step` moves past just this
 *   step, and `skip_all` leaves the walkthrough. The final `advance` marks
 *   the stage `completed`; `skip_step` on the last step or `skip_all` marks
 *   it `skipped`. Both terminal stages allow later asks.
 * - `focus_completed` is only for a focus phase that fully finished. Hosts
 *   must write it once per completion; it increments the count and keeps
 *   the timestamp of the first finish. Interrupted or reset phases must not
 *   emit it.
 * - `ask_shown` is written immediately after a selected ask is displayed.
 *   It remembers the launch number, so at most one ask can be selected in
 *   that launch.
 * - `ask_response` records `accepted` or `declined` once. An answered ask is
 *   never eligible again (neither accepted nor declined asks come back).
 *
 * `chooseOnboardingPrompt` returns only stable ids and indices, never copy.
 * Any `true` suppression flag makes it return null. A missing or unknown
 * context also returns null; pass an explicit object such as `{}` to say
 * that it is known to be safe to prompt.
 */

export const ONBOARDING_SCHEMA_VERSION = 1 as const;

export const onboardingSteps = [
  "meet_pet",
  "try_interaction",
  "start_first_focus",
] as const;

export type OnboardingStepId = (typeof onboardingSteps)[number];

/** Fixed priority used when more than one ask is eligible at the same time. */
export const onboardingAskPriority = ["telemetry", "autostart", "rating"] as const;

export type OnboardingAsk = (typeof onboardingAskPriority)[number];

/**
 * Product-draft gates. W2 may tune the numbers, but the hard floors in
 * `eligibleOnboardingAsks` (onboarding must be finished, never on the first
 * launch) and the answered-ask / one-ask-per-launch rules are not tunable.
 */
export const onboardingThresholds = {
  telemetry: { launches: 2, focusCompleted: 1 },
  autostart: { launches: 3, focusCompleted: 3 },
  rating: { launches: 3, focusCompleted: 10, daysSinceFirstFocus: 7 },
} as const;

export type OnboardingStage = "not_started" | "in_progress" | "completed" | "skipped";
export type OnboardingAnswer = "accepted" | "declined";
export type OnboardingResponses = Partial<Record<OnboardingAsk, OnboardingAnswer>>;

export type OnboardingState = {
  schemaVersion: typeof ONBOARDING_SCHEMA_VERSION;
  /** Current walkthrough stage; only `in_progress` shows a step. */
  stage: OnboardingStage;
  /** Zero-based current step for `in_progress`, otherwise the step count. */
  stepIndex: number;
  /** Number of real app launches, written by the host on `launch`. */
  launches: number;
  /** Number of fully finished focus phases, written on `focus_completed`. */
  focusCompleted: number;
  /** Injected timestamp of the first completed focus, or null before it. */
  firstFocusCompletedAtMs: number | null;
  /** `launches` value of the launch that already showed an ask, or null. */
  askShownAtLaunch: number | null;
  /** Final answer per ask; answered asks are never offered again. */
  askResponses: OnboardingResponses;
};

function makeInitialState(): OnboardingState {
  return {
    schemaVersion: ONBOARDING_SCHEMA_VERSION,
    stage: "not_started",
    stepIndex: 0,
    launches: 0,
    focusCompleted: 0,
    firstFocusCompletedAtMs: null,
    askShownAtLaunch: null,
    askResponses: {},
  };
}

export const initialOnboardingState: OnboardingState = makeInitialState();

export type OnboardingEvent =
  | { type: "launch" }
  | { type: "advance" }
  | { type: "skip_step" }
  | { type: "skip_all" }
  | { type: "focus_completed"; nowMs: number }
  | { type: "ask_shown"; ask: OnboardingAsk }
  | { type: "ask_response"; ask: OnboardingAsk; response: OnboardingAnswer };

export type OnboardingPromptContext = {
  /** Caller's current epoch milliseconds; needed only for the rating gate. */
  nowMs?: number | null;
  /** Explicit "do not disturb" marker. */
  suppressed?: boolean;
  hidden?: boolean;
  /** True when the caller cannot tell whether prompting is safe. */
  unknown?: boolean;
  focusRunning?: boolean;
  reminderPending?: boolean;
  /** The companion's silent-focus mode name, kept as given. */
  silent_focus?: boolean;
};

export type OnboardingStepPrompt = {
  kind: "step";
  stepId: OnboardingStepId;
  stepIndex: number;
};

export type OnboardingAskPrompt = {
  kind: "ask";
  ask: OnboardingAsk;
};

export type OnboardingPrompt = OnboardingStepPrompt | OnboardingAskPrompt;

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_COUNT = Number.MAX_SAFE_INTEGER;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStage(value: unknown): value is OnboardingStage {
  return value === "not_started" || value === "in_progress" || value === "completed" || value === "skipped";
}

function isOnboardingAsk(value: unknown): value is OnboardingAsk {
  return value === "telemetry" || value === "autostart" || value === "rating";
}

function sanitizeCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), MAX_COUNT);
}

function sanitizeTimestamp(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function sanitizeShownLaunch(value: unknown, launches: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const shownAt = Math.floor(value);
  return shownAt <= launches ? shownAt : null;
}

function sanitizeResponses(value: unknown): OnboardingResponses {
  const responses: OnboardingResponses = {};
  if (!isRecord(value)) return responses;
  for (const ask of onboardingAskPriority) {
    const response = value[ask];
    if (response === "accepted" || response === "declined") responses[ask] = response;
  }
  return responses;
}

function normalizeStepIndex(stage: OnboardingStage, value: unknown): number {
  if (stage === "in_progress") {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < onboardingSteps.length
      ? value
      : 0;
  }
  return stage === "not_started" ? 0 : onboardingSteps.length;
}

/**
 * Return a valid, JSON-serialisable state for any input.
 *
 * Unknown schema versions, invalid stages and malformed containers fall back
 * to a fresh default state. For a version-1 record the counters and answers
 * are kept where possible: invalid counts become 0, impossible step indexes
 * are repaired, unknown response values are dropped and an out-of-range
 * `askShownAtLaunch` cannot exceed the launch count. This function never
 * throws and never mutates its argument.
 */
export function normalizeOnboardingState(value: unknown): OnboardingState {
  try {
    if (!isRecord(value) || value.schemaVersion !== ONBOARDING_SCHEMA_VERSION) return makeInitialState();
    const stage = value.stage;
    if (!isStage(stage)) return makeInitialState();

    const launches = sanitizeCount(value.launches);
    const focusCompleted = sanitizeCount(value.focusCompleted);
    const firstFocusCompletedAtMs = focusCompleted === 0
      ? null
      : sanitizeTimestamp(value.firstFocusCompletedAtMs);

    return {
      schemaVersion: ONBOARDING_SCHEMA_VERSION,
      stage,
      stepIndex: normalizeStepIndex(stage, value.stepIndex),
      launches,
      focusCompleted,
      firstFocusCompletedAtMs,
      askShownAtLaunch: sanitizeShownLaunch(value.askShownAtLaunch, launches),
      askResponses: sanitizeResponses(value.askResponses),
    };
  } catch {
    return makeInitialState();
  }
}

function incrementCount(value: number): number {
  return value >= MAX_COUNT ? MAX_COUNT : value + 1;
}

/**
 * Apply one validated onboarding event and return a new state.
 *
 * Unknown event types, invalid enum values, negative or non-finite
 * timestamps and transitions that do not fit the current stage are ignored.
 * The input state and event are never mutated. A malformed state is first
 * repaired with `normalizeOnboardingState`, so the reducer is safe to call
 * on persisted or hand-built records.
 */
export function reduceOnboarding(state: OnboardingState, event: OnboardingEvent): OnboardingState {
  const base = normalizeOnboardingState(state);
  if (!event || typeof event !== "object") return base;

  switch (event.type) {
    case "launch": {
      const launches = incrementCount(base.launches);
      if (base.stage === "not_started") {
        return { ...base, stage: "in_progress", stepIndex: 0, launches };
      }
      return { ...base, launches };
    }
    case "advance": {
      if (base.stage !== "in_progress") return base;
      if (base.stepIndex >= onboardingSteps.length - 1) {
        return { ...base, stage: "completed", stepIndex: onboardingSteps.length };
      }
      return { ...base, stepIndex: base.stepIndex + 1 };
    }
    case "skip_step": {
      if (base.stage !== "in_progress") return base;
      if (base.stepIndex >= onboardingSteps.length - 1) {
        return { ...base, stage: "skipped", stepIndex: onboardingSteps.length };
      }
      return { ...base, stepIndex: base.stepIndex + 1 };
    }
    case "skip_all": {
      if (base.stage !== "in_progress") return base;
      return { ...base, stage: "skipped", stepIndex: onboardingSteps.length };
    }
    case "focus_completed": {
      const nowMs = event.nowMs;
      if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0) return base;
      const focusCompleted = incrementCount(base.focusCompleted);
      const firstFocusCompletedAtMs = base.focusCompleted === 0 ? nowMs : base.firstFocusCompletedAtMs;
      return { ...base, focusCompleted, firstFocusCompletedAtMs };
    }
    case "ask_shown": {
      if (!isOnboardingAsk(event.ask)) return base;
      if (base.stage !== "completed" && base.stage !== "skipped") return base;
      if (base.askShownAtLaunch === base.launches) return base;
      return { ...base, askShownAtLaunch: base.launches };
    }
    case "ask_response": {
      if (!isOnboardingAsk(event.ask)) return base;
      if (event.response !== "accepted" && event.response !== "declined") return base;
      if (base.askResponses[event.ask] !== undefined) return base;
      return { ...base, askResponses: { ...base.askResponses, [event.ask]: event.response } };
    }
    default:
      return base;
  }
}

function askMeetsThreshold(
  ask: OnboardingAsk,
  state: OnboardingState,
  nowMs: number | null | undefined,
): boolean {
  const threshold = onboardingThresholds[ask];
  if (state.launches < threshold.launches || state.focusCompleted < threshold.focusCompleted) return false;
  if (ask !== "rating") return true;

  const firstFocus = state.firstFocusCompletedAtMs;
  if (firstFocus === null) return false;
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0) return false;
  return nowMs - firstFocus >= onboardingThresholds.rating.daysSinceFirstFocus * DAY_MS;
}

/**
 * Unanswered asks whose gates are met, in prompt priority order.
 *
 * This does not look at suppression flags or at the one-ask-per-launch
 * marker; `chooseOnboardingPrompt` applies those. It does enforce the two
 * non-tunable floors: onboarding must be `completed` or `skipped`, and the
 * first launch (`launches <= 1`) never has an eligible ask. `nowMs` is only
 * required for the rating gate; without it rating stays ineligible.
 */
export function eligibleOnboardingAsks(
  state: OnboardingState,
  nowMs?: number | null,
): OnboardingAsk[] {
  const current = normalizeOnboardingState(state);
  if (current.stage !== "completed" && current.stage !== "skipped") return [];
  if (current.launches <= 1) return [];

  const eligible: OnboardingAsk[] = [];
  for (const ask of onboardingAskPriority) {
    if (current.askResponses[ask] !== undefined) continue;
    if (askMeetsThreshold(ask, current, nowMs)) eligible.push(ask);
  }
  return eligible;
}

/**
 * Pick what the caller may show right now, or null when nothing is safe.
 *
 * Suppression wins over everything: any truthy flag on the context, a null
 * context, or a non-object context returns null (fail closed). Onboarding
 * steps come before asks while `in_progress`. After onboarding, the first
 * eligible unanswered ask in priority order is returned, unless this launch
 * already showed an ask. A returned step or ask carries IDs/indices only;
 * the caller owns wording and presentation.
 */
export function chooseOnboardingPrompt(
  state: OnboardingState,
  context: OnboardingPromptContext | null = null,
): OnboardingPrompt | null {
  if (!context || typeof context !== "object" || Array.isArray(context)) return null;
  if (
    context.suppressed ||
    context.hidden ||
    context.unknown ||
    context.focusRunning ||
    context.reminderPending ||
    context.silent_focus
  ) {
    return null;
  }

  const current = normalizeOnboardingState(state);
  if (current.stage === "in_progress") {
    const stepId: OnboardingStepId | undefined = onboardingSteps[current.stepIndex];
    if (stepId === undefined) return null;
    return { kind: "step", stepId, stepIndex: current.stepIndex };
  }
  if (current.stage !== "completed" && current.stage !== "skipped") return null;
  if (current.askShownAtLaunch === current.launches) return null;

  const eligible = eligibleOnboardingAsks(current, context.nowMs);
  if (eligible.length === 0) return null;
  return { kind: "ask", ask: eligible[0] };
}
