import type { CharacterId } from "./characters";
import { interactionLines, type InteractionKind } from "./lines.ts";
import type { Snapshot } from "./timer";

export type Interaction = InteractionKind;

export function interactionMessage(character: CharacterId, action: Interaction) {
  return interactionLines[character]?.[action] ?? interactionLines.tomato[action];
}
export function petMood(timer: Snapshot | null) {
  if (timer?.status === "completed") return "celebrate";
  if (timer?.status === "running") return timer.phase === "focus" ? "focus" : "rest";
  return "idle";
}
export function progressPercent(timer: Snapshot | null) {
  if (!timer || timer.plannedSeconds <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - timer.remainingSeconds / timer.plannedSeconds) * 100));
}
