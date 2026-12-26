/**
 * Reduced-motion detection helpers (pure).
 *
 * The system preference is read only through the caller-injected
 * `matchMediaFn`. There is no ambient media-query access, so the module is safe
 * in tests, workers and non-browser environments: when the injector is missing
 * (or misbehaves) the answer is "no system preference" instead of a thrown
 * exception. The existing settings flag stays authoritative when it is enabled;
 * the system preference can only add to it.
 */

/** Minimal injected media-query reader, compatible with the browser media query API. */
export type MatchMediaFn = (query: string) => { matches: boolean };

/** Canonical media query; exported so callers and tests share one string. */
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Whether the OS/browser asks for reduced motion, using the injected reader.
 *
 * Returns false when no reader is injected, when the reader throws, or when it
 * returns anything other than an object whose `matches` is literally `true`.
 */
export function systemPrefersReducedMotion(matchMediaFn?: MatchMediaFn): boolean {
  if (typeof matchMediaFn !== "function") return false;
  try {
    const media = matchMediaFn(REDUCED_MOTION_QUERY) as { matches?: unknown } | null | undefined;
    return media !== null && media !== undefined && media.matches === true;
  } catch {
    return false;
  }
}

/**
 * Effective reduced-motion flag: the user setting OR the system preference.
 *
 * Only a literal `true` setting enables it; every other value (including a
 * missing one) defers to the system preference.
 */
export function effectiveReducedMotion(
  settingValue: boolean,
  matchMediaFn?: MatchMediaFn,
): boolean {
  if (settingValue === true) return true;
  return systemPrefersReducedMotion(matchMediaFn);
}
