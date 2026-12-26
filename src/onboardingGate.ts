/**
 * W1-07 onboarding prompt gate.
 *
 * `App.tsx` used to decide inline whether an onboarding step or a delayed ask
 * may appear. This module is the pure, unit-testable version of that decision:
 * it takes the host snapshot (persisted state, store readiness, timer, pending
 * reminder, presence and quiet hours) and returns what may be shown right now,
 * plus a stable English diagnostic code when nothing may be shown.
 *
 * The rules mirror the host effect:
 * - a missing persisted state, stores that are not ready yet, an Esc dismissal
 *   for this launch, a paused or completed timer, a pending reminder, a hidden
 *   window (fullscreen / auto hidden), quiet hours, and the ignored-launch
 *   limit all suppress onboarding;
 * - otherwise `chooseOnboardingPrompt` is asked with the same context the host
 *   built: `nowMs`, `focusRunning`, `reminderPending` and `hidden`;
 * - an ask is only shown when the caller allowlisted it. The host currently
 *   allowlists only `autostart`, because telemetry and the rating ask have no
 *   working action to offer yet.
 *
 * All time and configuration values are injected. This module never reads the
 * clock, storage, the DOM or SDKs, never throws on hostile input, and never
 * mutates its argument. Malformed input fails closed: a missing state reads as
 * `missing_state`, an unknown timer status reads as `timer_busy`, any truthy
 * host guard suppresses, and a malformed allowlist blocks asks.
 */
import type { OnboardingAsk, OnboardingPrompt, OnboardingState } from "./onboarding.ts";
import { chooseOnboardingPrompt } from "./onboarding.ts";

export type OnboardingGateInput = {
  state: OnboardingState | null;
  storesReady: boolean;
  dismissed: boolean;          // the user collapsed this launch's prompt with Esc
  timerStatus: "ready" | "running" | "paused" | "completed";
  timerPhase: "focus" | "short_break" | "long_break";
  reminderPending: boolean;
  hidden: boolean;             // fullscreen, auto hidden or otherwise not visible
  quietHoursActive: boolean;
  launchesOverNagLimit: boolean; // consecutive ignored launches; the caller computes the threshold
  allowedAsks: readonly OnboardingAsk[];
  nowMs: number;
};

export type OnboardingGateResult = {
  prompt: OnboardingPrompt | null;
  /** Stable English code, diagnostics only: null means the prompt may appear. */
  suppressedBy:
    | "missing_state"
    | "stores_not_ready"
    | "dismissed"
    | "timer_busy"
    | "reminder_pending"
    | "hidden"
    | "quiet_hours"
    | "nag_limit"
    | "ask_not_actionable"
    | null;
};

type SuppressionCode = NonNullable<OnboardingGateResult["suppressedBy"]>;
type TimerStatus = OnboardingGateInput["timerStatus"];

function isObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function suppressed(suppressedBy: SuppressionCode): OnboardingGateResult {
  return { prompt: null, suppressedBy };
}

function normalizeTimerStatus(value: unknown): TimerStatus | null {
  return value === "ready" || value === "running" || value === "paused" || value === "completed"
    ? value
    : null;
}

function askAllowed(ask: OnboardingAsk, allowedAsks: readonly OnboardingAsk[]): boolean {
  return Array.isArray(allowedAsks) && allowedAsks.includes(ask);
}

/**
 * Whether `currentMinute` falls inside a quiet-hours window
 *
 * Minutes are minutes since midnight (0..1439). A window may cross midnight
 * (`start > end`, for example 23:00 -> 07:00); the start is inclusive and the
 * end is exclusive. Equal start and end means the window is undefined and is
 * never active, which is how the host treats unset quiet hours. Values that are
 * not finite numbers are also treated as "no window" so the predicate never
 * throws.
 */
export function quietHoursActive(currentMinute: number, startMinute: number, endMinute: number): boolean {
  if (!Number.isFinite(currentMinute) || !Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return false;
  }
  if (startMinute === endMinute) return false;
  return startMinute < endMinute
    ? currentMinute >= startMinute && currentMinute < endMinute
    : currentMinute >= startMinute || currentMinute < endMinute;
}

/**
 * Decide what onboarding may show right now.
 *
 * When every host-level guard is clear and the returned ask is allowlisted, the
 * result carries the same prompt `chooseOnboardingPrompt` would return and
 * `suppressedBy: null`. Otherwise `prompt` is null and `suppressedBy` names the
 * first matching guard. The guard order is fixed (state, stores, dismissal,
 * timer, reminder, visibility, quiet hours, nag limit, allowlist), so the code
 * is stable when several guards hold at once.
 *
 * `timer_busy` also covers a running focus: that is the status the host forwards
 * to `chooseOnboardingPrompt` as `focusRunning`, which makes it return null.
 *
 * `ask_not_actionable` also covers the cases where `chooseOnboardingPrompt`
 * itself returns null (a walkthrough that has not started, no eligible ask yet,
 * or an ask already shown this launch). The gate exposed nothing, so it must
 * still report a code.
 *
 * `timerPhase` is part of the snapshot for the caller, but it does not change
 * the decision: the host rule depends on the timer status only.
 */
export function gateOnboardingPrompt(input: OnboardingGateInput): OnboardingGateResult {
  if (!isObject(input)) return suppressed("missing_state");
  const state = input.state;
  if (state === null || typeof state !== "object") return suppressed("missing_state");
  if (input.storesReady !== true) return suppressed("stores_not_ready");
  if (input.dismissed) return suppressed("dismissed");

  const status = normalizeTimerStatus(input.timerStatus);
  if (status === null || status === "paused" || status === "completed") return suppressed("timer_busy");
  if (input.reminderPending) return suppressed("reminder_pending");
  if (input.hidden) return suppressed("hidden");
  if (input.quietHoursActive) return suppressed("quiet_hours");
  if (input.launchesOverNagLimit) return suppressed("nag_limit");

  const prompt = chooseOnboardingPrompt(state, {
    nowMs: input.nowMs,
    focusRunning: status === "running",
    reminderPending: Boolean(input.reminderPending),
    hidden: Boolean(input.hidden),
  });
  if (prompt === null) return suppressed(status === "running" ? "timer_busy" : "ask_not_actionable");
  if (prompt.kind === "ask" && !askAllowed(prompt.ask, input.allowedAsks)) {
    return suppressed("ask_not_actionable");
  }
  return { prompt, suppressedBy: null };
}
