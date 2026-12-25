/**
 * Pure, deterministic render scheduling policy for the pet renderer.
 *
 * This module only returns a decision. It never requests animation frames,
 * schedules timers, reads the clock, touches the DOM/storage, or pauses
 * Rive; the caller owns those effects and applies the returned plan.
 *
 * Precedence (highest first):
 * 1. Hard stop: invalid input, `visible === false`, `fullscreen === true`,
 *    `screenLocked === true`, then `mode === "hidden"` (in that order).
 * 2. `reducedMotion === true`: event-driven only, no continuous loop.
 * 3. `throttled === true`: loop at THROTTLED_FPS, physics and gaze off.
 * 4. `dragging === true`: loop at MAX_FPS, physics and gaze on.
 * 5. `mode === "rest_interactive"` or `mode === "silent_focus"`: 30fps with
 *    physics and gaze on.
 * 6. `mode === "idle_companion"`: 30fps while `idleMs < IDLE_SETTLE_MS`;
 *    at or above that threshold settle (no continuous loop, no physics/gaze)
 *    with a finite one-shot wake after SPARSE_WAKE_INTERVAL_MS.
 *
 * Hard stops always win over dragging, focus, rest and idle state.
 * `throttled` and `reducedMotion` can never re-enable a hard-stopped plan.
 * For a running loop, `nextFrameDelayMs` is the integer frame interval
 * derived from fps (`Math.round(1000 / fps)`): 17ms at 60fps and 33ms at
 * 30fps. `nextFrameDelayMs === null` means no scheduled callback. The
 * idle-settle plan uses a finite sparse wake delay instead and still has
 * `runLoop === false`; it is not a request to keep rendering.
 *
 * `idleMs` is the caller-supplied elapsed time since the last user activity.
 * It is the only numeric input; negative, non-finite or non-numeric values
 * fail closed as invalid input. This module keeps no state, never mutates
 * `input`, and equal inputs always produce equal plans.
 */

/** Input mode from the companion state machine. `hidden` is a hard stop. */
export type RenderMode = "silent_focus" | "idle_companion" | "rest_interactive" | "hidden";

/** Stable English reason codes returned by `planRender`. */
export type RenderReason =
  | "invalid_input"
  | "not_visible"
  | "fullscreen"
  | "screen_locked"
  | "mode_hidden"
  | "reduced_motion"
  | "throttled"
  | "dragging"
  | "rest_interactive"
  | "silent_focus"
  | "idle_companion"
  | "idle_settled";

/** `idle_companion` settles after this long without user activity. */
export const IDLE_SETTLE_MS = 60000;

/** One-shot wake interval after idle settle. Not a request to keep looping. */
export const SPARSE_WAKE_INTERVAL_MS = 5000;

/** Highest frame rate this scheduler will ever request. */
export const MAX_FPS = 60;

/** Frame-rate cap while power saving or a remote desktop is active. */
export const THROTTLED_FPS = 30;

/** Frame rate for non-settled background modes. */
const BASE_FPS = 30;

/** All signals are supplied by the caller; no system signal is read here. */
export type RenderInput = Readonly<{
  visible: boolean;
  fullscreen: boolean;
  screenLocked: boolean;
  mode: RenderMode;
  /** Elapsed milliseconds since the last user activity. */
  idleMs: number;
  dragging: boolean;
  reducedMotion: boolean;
  throttled: boolean;
}>;

/** The only possible frame-rate values in a render plan. */
export type RenderFps = 0 | 30 | 60;

/** Complete scheduler decision. The caller owns all rendering effects. */
export type RenderPlan = Readonly<{
  runLoop: boolean;
  fps: RenderFps;
  nextFrameDelayMs: number | null;
  allowPhysics: boolean;
  allowGaze: boolean;
  reason: RenderReason;
}>;

const RENDER_MODES: ReadonlySet<string> = new Set<RenderMode>([
  "silent_focus",
  "idle_companion",
  "rest_interactive",
  "hidden",
]);

function stopped(reason: RenderReason): RenderPlan {
  return {
    runLoop: false,
    fps: 0,
    nextFrameDelayMs: null,
    allowPhysics: false,
    allowGaze: false,
    reason,
  };
}

function looping(
  fps: 30 | 60,
  allowPhysics: boolean,
  allowGaze: boolean,
  reason: RenderReason,
): RenderPlan {
  return {
    runLoop: true,
    fps,
    nextFrameDelayMs: Math.round(1000 / fps),
    allowPhysics,
    allowGaze,
    reason,
  };
}

/**
 * Turn the caller's visibility, mode and activity signals into a render plan.
 *
 * Precedence (highest first): hard stop > reducedMotion > throttled >
 * visible dragging > rest/ritual or silent focus > idle companion.
 * The function is pure, deterministic and never mutates `input`.
 */
export function planRender(input: RenderInput): RenderPlan {
  if (!input || typeof input !== "object") return stopped("invalid_input");

  if (
    typeof input.visible !== "boolean" ||
    typeof input.fullscreen !== "boolean" ||
    typeof input.screenLocked !== "boolean" ||
    typeof input.mode !== "string" ||
    !RENDER_MODES.has(input.mode) ||
    typeof input.idleMs !== "number" ||
    !Number.isFinite(input.idleMs) ||
    input.idleMs < 0 ||
    typeof input.dragging !== "boolean" ||
    typeof input.reducedMotion !== "boolean" ||
    typeof input.throttled !== "boolean"
  ) {
    return stopped("invalid_input");
  }

  // Hard stops win over every other signal, including dragging and focus.
  if (!input.visible) return stopped("not_visible");
  if (input.fullscreen) return stopped("fullscreen");
  if (input.screenLocked) return stopped("screen_locked");
  if (input.mode === "hidden") return stopped("mode_hidden");

  // Reduced motion is event-driven: no continuous loop and no continuous
  // physics/gaze. The caller refreshes on click, drag or state changes.
  if (input.reducedMotion) return stopped("reduced_motion");
  if (input.throttled) return looping(THROTTLED_FPS, false, false, "throttled");
  if (input.dragging) return looping(MAX_FPS, true, true, "dragging");

  if (input.mode === "rest_interactive") {
    return looping(BASE_FPS, true, true, "rest_interactive");
  }
  if (input.mode === "silent_focus") {
    return looping(BASE_FPS, true, true, "silent_focus");
  }

  // Only `idle_companion` remains after the priority checks above.
  if (input.idleMs >= IDLE_SETTLE_MS) {
    return {
      runLoop: false,
      fps: 0,
      nextFrameDelayMs: SPARSE_WAKE_INTERVAL_MS,
      allowPhysics: false,
      allowGaze: false,
      reason: "idle_settled",
    };
  }
  return looping(BASE_FPS, true, true, "idle_companion");
}
