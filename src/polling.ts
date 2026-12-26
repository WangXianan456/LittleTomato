/**
 * On-demand polling cadence policy (pure).
 *
 * The app-level state poll (timer / reminder / presence) currently runs on a
 * fixed one-second cadence. A fixed cadence is wasteful while the surface is
 * invisible or while the render plan has already settled into idle, and it is
 * too slow while a user action's IPC reply is still outstanding. This module
 * only decides how long to wait before the next poll; scheduling, cancellation
 * and cleanup stay with the caller.
 *
 * Precedence (highest first):
 * 1. `busy` -> 500 ms (`POLL_DELAY_BUSY_MS`). An action result should appear as
 *    soon as the round trip can answer. This outranks `hidden` on purpose: the
 *    surface can hide while an action is still in flight, and the action's
 *    result must still be observed.
 * 2. `hidden` -> 5000 ms (`POLL_DELAY_HIDDEN_MS`). Nothing on screen changes,
 *    but the timer and reminder state must still be discovered soon after the
 *    surface returns.
 * 3. `settled` -> 3000 ms (`POLL_DELAY_SETTLED_MS`). The render plan already
 *    reports `shouldAnimate === false`, so only rare state changes matter.
 * 4. focused and not settled -> 1000 ms (`POLL_DELAY_ACTIVE_MS`); visible but
 *    unfocused -> 1500 ms (`POLL_DELAY_UNFOCUSED_MS`). The focused surface is
 *    the one being looked at; a background surface can afford some latency.
 *
 * Fail-safe: a malformed field, a missing field or a non-record context never
 * throws and is never read as `hidden` (which would starve a healthy loop at
 * 5000 ms) or as `busy` (which would spin it at 500 ms). Such a call falls back
 * to the focused-active 1000 ms cadence (`POLL_DELAY_FALLBACK_MS`), the middle
 * of the documented 500..5000 ms range, with reason `"active"`. The `PollPlan`
 * reason union has no separate invalid value by design, so a caller that needs
 * to distinguish a fallback keeps its own input check.
 *
 * Purity: the four own fields are the only inputs. No clock, timer, animation
 * frame, page object, storage or global state is read, no `Math.random` is
 * used, nothing is mutated, and equal contexts always produce equal plans.
 * Unknown extra keys are ignored, so a larger state object may be spread into
 * the context.
 */

/** Caller-owned signals for one poll decision. */
export type PollContext = {
  /**
   * The surface is invisible: minimized, auto-hidden in fullscreen, or the
   * visibility flag says hidden.
   */
  hidden: boolean;
  /** The render plan has reached idle settle (`shouldAnimate === false`). */
  settled: boolean;
  /** A user action or its pending IPC round trip is still outstanding. */
  busy: boolean;
  /** The surface owns keyboard focus. */
  focused: boolean;
};

/** Stable English reason codes returned by `pollDelay`; never user-facing copy. */
export type PollReason = "active" | "hidden" | "settled" | "busy";

/** Complete polling decision. The caller owns the actual scheduling. */
export type PollPlan = { delayMs: number; reason: PollReason };

/** Fast cadence while an action / IPC round trip is outstanding. */
export const POLL_DELAY_BUSY_MS = 500;

/** Default cadence for a focused surface that is still animating. */
export const POLL_DELAY_ACTIVE_MS = 1000;

/** Fail-safe cadence used when the context is malformed or missing a field. */
export const POLL_DELAY_FALLBACK_MS = 1000;

/** Cadence for a visible but unfocused surface that is still animating. */
export const POLL_DELAY_UNFOCUSED_MS = 1500;

/** Cadence once the render plan has settled into idle. */
export const POLL_DELAY_SETTLED_MS = 3000;

/** Slowest cadence while the surface is invisible. */
export const POLL_DELAY_HIDDEN_MS = 5000;

const POLL_REASONS: ReadonlySet<string> = new Set<PollReason>([
  "active",
  "hidden",
  "settled",
  "busy",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A signal is valid only when it is literally a boolean; 0, 1 and "true" are not. */
function readSignal(record: Record<string, unknown>, key: keyof PollContext): boolean | null {
  const value = record[key];
  return typeof value === "boolean" ? value : null;
}

/** All four signals must be present booleans; `null` marks a missing or invalid one. */
function readContext(context: unknown): PollContext | null {
  if (!isRecord(context)) return null;
  const hidden = readSignal(context, "hidden");
  const settled = readSignal(context, "settled");
  const busy = readSignal(context, "busy");
  const focused = readSignal(context, "focused");
  if (hidden === null || settled === null || busy === null || focused === null) return null;
  return { hidden, settled, busy, focused };
}

/** Structural check for a plan held by the caller between ticks. */
function isPollPlan(value: unknown): value is PollPlan {
  if (!isRecord(value)) return false;
  const reason = value.reason;
  if (typeof reason !== "string" || !POLL_REASONS.has(reason)) return false;
  const delayMs = value.delayMs;
  return (
    typeof delayMs === "number" &&
    Number.isInteger(delayMs) &&
    delayMs >= POLL_DELAY_BUSY_MS &&
    delayMs <= POLL_DELAY_HIDDEN_MS
  );
}

function failSafePlan(): PollPlan {
  return { delayMs: POLL_DELAY_FALLBACK_MS, reason: "active" };
}

/**
 * Visible, focused, still animating, not busy: feeding it to `pollDelay`
 * returns the 1000 ms fallback, so a broken call can neither starve nor spin
 * the loop.
 */
function failSafeContext(): PollContext {
  return { hidden: false, settled: false, busy: false, focused: true };
}

/**
 * Decide how long the caller should wait before the next state poll.
 *
 * Precedence (highest first): `busy` > `hidden` > `settled` > focused/unfocused.
 * Pure, deterministic, never throws and never mutates `context`.
 */
export function pollDelay(context: PollContext): PollPlan {
  const signals = readContext(context as unknown);
  if (signals === null) return failSafePlan();

  // An outstanding action outranks everything, including an invisible surface.
  if (signals.busy) return { delayMs: POLL_DELAY_BUSY_MS, reason: "busy" };
  if (signals.hidden) return { delayMs: POLL_DELAY_HIDDEN_MS, reason: "hidden" };
  if (signals.settled) return { delayMs: POLL_DELAY_SETTLED_MS, reason: "settled" };
  return {
    delayMs: signals.focused ? POLL_DELAY_ACTIVE_MS : POLL_DELAY_UNFOCUSED_MS,
    reason: "active",
  };
}

/**
 * Convenience projection from one decided tick to the context of the next one.
 *
 * `busy` is cleared: the scheduled poll is itself the observation of the action
 * that made this tick busy, and a still-outstanding action has to re-assert
 * `busy` before the following `pollDelay` call. `hidden`, `settled` and
 * `focused` are carried over unchanged; they describe the surface, not the
 * tick, so the caller still owns refreshing them from real events.
 *
 * Invalid context or invalid plan -> the fail-safe context documented above
 * (`pollDelay` then returns the 1000 ms fallback). A structurally valid plan
 * whose delay does not match the current context is tolerated, because a caller
 * may legitimately hold a plan across ticks while its context changes. Pure:
 * never throws and never mutates either argument.
 */
export function nextPollState(context: PollContext, plan: PollPlan): PollContext {
  const signals = readContext(context as unknown);
  if (signals === null || !isPollPlan(plan)) return failSafeContext();
  return {
    hidden: signals.hidden,
    settled: signals.settled,
    busy: false,
    focused: signals.focused,
  };
}
