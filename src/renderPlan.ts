/**
 * App-level on-demand render plan adapter (pure).
 *
 * Turns the caller's companion/timer signals into an `AppRenderPlan`. The
 * frame-rate and settle decision is delegated to `renderScheduler.planRender`
 * and is never reimplemented here: this module only derives the companion
 * mode label, the idle arithmetic and a flat debug summary.
 *
 * Mapping onto `renderScheduler.RenderInput`:
 * - `hidden === true` -> scheduler `mode: "hidden"` (hard stop, reason
 *   `mode_hidden`).
 * - `visible` is passed through; `visible !== true` becomes the scheduler's
 *   hard stop, so visibility must be positively asserted by the caller.
 * - `timerStatus === "running" && timerPhase === "focus"` -> `silent_focus`.
 * - `timerStatus === "running"` with a break phase -> `rest_interactive`.
 *   This mirrors `decideCompanion`, so the two adapters always agree; a paused,
 *   completed or never-started break is `idle_companion`.
 * - anything else -> `idle_companion` (settles after `IDLE_SETTLE_MS` idle).
 * - `interacting` -> scheduler `dragging` (60fps; a dragging plan outranks the
 *   idle settle inside the scheduler, so interacting never settles).
 * - `reducedMotion` -> scheduler `reducedMotion` (event driven, fps 0, so the
 *   frame rate is never above 30fps).
 * - `fullscreen` / `screenLocked` have no separate signal here; the caller
 *   folds them into `hidden` / `visible`. `throttled` has no source either and
 *   is always false.
 *
 * Time handling:
 * - `lastActivityMs === null` means "no activity known yet" and counts as
 *   idleMs 0, so a freshly launched companion still animates.
 * - idleMs = clamp(nowMs - lastActivityMs, 0, ...); a timestamp in the future
 *   (clock skew) also counts as idleMs 0.
 * - `settleAtMs` is the future instant at which an `idle_companion` loop should
 *   be re-planned into settle: `nowMs + (IDLE_SETTLE_MS - idleMs)`. It is null
 *   when the scheduler requests no loop, when the mode is not `idle_companion`,
 *   while `interacting` is true, and when the plan is already settled (there is
 *   no future transition left to schedule).
 *
 * Safety:
 * - Never throws. A malformed record or field fails closed with the scheduler's
 *   own `invalid_input` reason (fps 0, no animation, animation flag false).
 * - `undefined` means "omitted" and uses the defaults documented below; an
 *   explicitly provided value of the wrong type is invalid. Unknown extra keys
 *   are ignored, so callers may spread a larger state object.
 * - Inputs are only read: no clock, timer, animation frame, DOM, storage or
 *   global access. Equal inputs always produce equal plans.
 */

import { IDLE_SETTLE_MS, planRender } from "./renderScheduler.ts";
import type { RenderInput, RenderMode, RenderPlan, RenderReason } from "./renderScheduler.ts";

/** Caller-owned companion/timer signals for one render decision. */
export type AppRenderInput = {
  /** The pet window is visible on screen. */
  visible: boolean;
  /** Hidden by fullscreen, the tray or the OS. */
  hidden: boolean;
  timerStatus: "ready" | "running" | "paused" | "completed";
  timerPhase: "focus" | "short_break" | "long_break";
  /** The user is dragging or otherwise interacting right now. */
  interacting: boolean;
  /** Settings "reduce motion" or `prefers-reduced-motion: reduce`. */
  reducedMotion: boolean;
  /** Caller-supplied current time in milliseconds. Defaults to 0 when omitted. */
  nowMs: number;
  /** Last user activity timestamp, or null when no activity is known yet. */
  lastActivityMs: number | null;
};

/** Complete decision. The caller owns every rendering effect. */
export type AppRenderPlan = Readonly<{
  mode: RenderMode;
  fps: 0 | 30 | 60;
  /** Frame interval in whole milliseconds; null exactly when fps is 0. */
  frameIntervalMs: number | null;
  /** Future instant at which an idle companion loop should settle, or null. */
  settleAtMs: number | null;
  /** Stable English reason from `planRender`; never user-facing copy. */
  reason: RenderReason;
  /** True exactly when the scheduler requests continuous frames. */
  shouldAnimate: boolean;
}>;

type TimerStatus = AppRenderInput["timerStatus"];
type TimerPhase = AppRenderInput["timerPhase"];

type NormalizedInput = Readonly<{
  visible: boolean;
  hidden: boolean;
  timerStatus: TimerStatus;
  timerPhase: TimerPhase;
  interacting: boolean;
  reducedMotion: boolean;
  /** NaN marks an invalid record: the scheduler then fails closed. */
  idleMs: number;
  /** Caller clock used only for the settle hint. */
  nowMs: number;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimerStatus(value: unknown): value is TimerStatus {
  return value === "ready" || value === "running" || value === "paused" || value === "completed";
}

function isTimerPhase(value: unknown): value is TimerPhase {
  return value === "focus" || value === "short_break" || value === "long_break";
}

/** `undefined` = omitted (use the fallback); anything that is not a boolean = invalid. */
function readBoolean(value: unknown, fallback: boolean): boolean | null {
  if (value === undefined) return fallback;
  return typeof value === "boolean" ? value : null;
}

/** `undefined` = omitted (use the default enum value); unknown values = invalid. */
function readTimerStatus(value: unknown): TimerStatus | null {
  if (value === undefined) return "ready";
  return isTimerStatus(value) ? value : null;
}

function readTimerPhase(value: unknown): TimerPhase | null {
  if (value === undefined) return "focus";
  return isTimerPhase(value) ? value : null;
}

function readFinite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Elapsed time since the last activity, clamped to a finite non-negative value. */
function idleFrom(nowMs: number, lastActivityMs: number): number {
  const elapsed = nowMs - lastActivityMs;
  if (!Number.isFinite(elapsed)) return Number.MAX_SAFE_INTEGER;
  return elapsed > 0 ? elapsed : 0;
}

function invalidRecord(): NormalizedInput {
  return {
    visible: false,
    hidden: false,
    timerStatus: "ready",
    timerPhase: "focus",
    interacting: false,
    reducedMotion: false,
    idleMs: Number.NaN,
    nowMs: 0,
  };
}

function normalize(rawInput: unknown): NormalizedInput {
  if (!isRecord(rawInput)) return invalidRecord();

  const visible = readBoolean(rawInput.visible, false);
  const hidden = readBoolean(rawInput.hidden, false);
  const interacting = readBoolean(rawInput.interacting, false);
  const reducedMotion = readBoolean(rawInput.reducedMotion, false);
  const timerStatus = readTimerStatus(rawInput.timerStatus);
  const timerPhase = readTimerPhase(rawInput.timerPhase);
  if (
    visible === null ||
    hidden === null ||
    interacting === null ||
    reducedMotion === null ||
    timerStatus === null ||
    timerPhase === null
  ) {
    return invalidRecord();
  }

  const nowMs = rawInput.nowMs === undefined ? 0 : readFinite(rawInput.nowMs);
  if (nowMs === null) return invalidRecord();

  let idleMs = 0;
  const rawLastActivity = rawInput.lastActivityMs;
  if (rawLastActivity !== undefined && rawLastActivity !== null) {
    const lastActivityMs = readFinite(rawLastActivity);
    if (lastActivityMs === null) return invalidRecord();
    idleMs = idleFrom(nowMs, lastActivityMs);
  }

  return { visible, hidden, timerStatus, timerPhase, interacting, reducedMotion, idleMs, nowMs };
}

/** The companion mode label; the scheduler owns the frame decision. */
function resolveMode(state: NormalizedInput): RenderMode {
  if (state.hidden) return "hidden";
  if (state.timerStatus === "running" && state.timerPhase === "focus") return "silent_focus";
  if (state.timerStatus === "running") return "rest_interactive";
  return "idle_companion";
}

function resolveSettleAtMs(
  state: NormalizedInput,
  mode: RenderMode,
  decision: RenderPlan,
): number | null {
  if (!decision.runLoop || mode !== "idle_companion" || state.interacting) return null;
  const remainingMs = IDLE_SETTLE_MS - state.idleMs;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;
  const settleAtMs = state.nowMs + remainingMs;
  return Number.isFinite(settleAtMs) && settleAtMs > state.nowMs ? settleAtMs : null;
}

/**
 * Turn companion/timer signals into an on-demand render plan.
 *
 * Pure and deterministic; the frame-rate, interval and settle precedence all
 * come from `renderScheduler.planRender`. Never throws and never mutates
 * `input`.
 */
export function planAppRender(input: AppRenderInput): AppRenderPlan {
  const state = normalize(input as unknown);
  const mode = resolveMode(state);
  const decision = planRender({
    visible: state.visible,
    fullscreen: false,
    screenLocked: false,
    mode,
    idleMs: state.idleMs,
    dragging: state.interacting,
    reducedMotion: state.reducedMotion,
    throttled: false,
  } satisfies RenderInput);

  const fps = decision.fps;
  return {
    mode,
    fps,
    frameIntervalMs: fps > 0 ? decision.nextFrameDelayMs : null,
    settleAtMs: resolveSettleAtMs(state, mode, decision),
    reason: decision.reason,
    shouldAnimate: decision.runLoop && fps > 0,
  };
}

/** Flat summary for debug overlays and log lines. */
export function describeRenderPlan(plan: AppRenderPlan): {
  mode: AppRenderPlan["mode"];
  fps: number;
  intervalMs: number | null;
} {
  if (plan === null || typeof plan !== "object" || Array.isArray(plan)) {
    return { mode: "hidden", fps: 0, intervalMs: null };
  }
  return { mode: plan.mode, fps: plan.fps, intervalMs: plan.frameIntervalMs };
}
