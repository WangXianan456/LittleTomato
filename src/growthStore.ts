/**
 * 成长状态与环境反应历史的持久化规范化。
 *
 * `stateStore` 只认识“信封 + normalize 函数”，校验规则放在这里：
 * 读到的 JSON 可能来自旧版本、损坏文件或手工编辑，任何非法值都要退回默认值，
 * 而不是让桌宠在启动时崩溃。
 */
import {
  GROWTH_SCHEMA_VERSION,
  GROWTH_STAGES,
  MAX_ENERGY,
  MIN_ENERGY,
  stageForGrowth,
  type GrowthStage,
  type GrowthState,
} from "./growth.ts";

/** 去重集合的保留上限：只留最近的完成 id，避免长期用户把存档写爆。 */
export const APPLIED_EVENT_ID_LIMIT = 200;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isCount(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

function isStage(value: unknown): value is GrowthStage {
  return typeof value === "string" && (GROWTH_STAGES as readonly string[]).includes(value);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** 读回成长快照；字段不完整或被篡改时返回 null，由 store 退回初始档案。 */
export function normalizeGrowthState(value: unknown): GrowthState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== GROWTH_SCHEMA_VERSION) return null;
  if (!isCount(raw.growth)) return null;
  if (!isFiniteNumber(raw.energy)) return null;
  if (!isCount(raw.focusCompleted)) return null;
  if (!isCount(raw.breakCompleted)) return null;
  const appliedEventIds = Array.isArray(raw.appliedEventIds)
    ? raw.appliedEventIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : null;
  if (appliedEventIds === null) return null;
  const growth = raw.growth;
  // 阶段只由成长值决定；读回来的 stage 与推导不一致时以推导为准。
  const stage = isStage(raw.stage) && raw.stage === stageForGrowth(growth) ? raw.stage : stageForGrowth(growth);
  return {
    schemaVersion: GROWTH_SCHEMA_VERSION,
    growth,
    energy: clamp(raw.energy, MIN_ENERGY, MAX_ENERGY),
    stage,
    focusCompleted: raw.focusCompleted,
    breakCompleted: raw.breakCompleted,
    appliedEventIds: appliedEventIds.slice(-APPLIED_EVENT_ID_LIMIT),
  };
}

/** 写回前裁剪去重集合：幂等语义只需要最近若干条完成记录。 */
export function trimAppliedEventIds(state: GrowthState, limit: number = APPLIED_EVENT_ID_LIMIT): GrowthState {
  if (!state || !Array.isArray(state.appliedEventIds)) return state;
  const size = Number.isInteger(limit) && limit > 0 ? limit : APPLIED_EVENT_ID_LIMIT;
  if (state.appliedEventIds.length <= size) return state;
  return { ...state, appliedEventIds: state.appliedEventIds.slice(-size) };
}

/** 环境反应的去重历史：已展示过的 dedupeKey 与上次反应时间。 */
export type AmbientHistory = {
  schemaVersion: 1;
  seenReactionKeys: string[];
  lastReactionAt: number | null;
  lastFocusCompletedAt: number | null;
};

export const INITIAL_AMBIENT_HISTORY: AmbientHistory = Object.freeze({
  schemaVersion: 1 as const,
  seenReactionKeys: [] as string[],
  lastReactionAt: null as number | null,
  lastFocusCompletedAt: null as number | null,
});

export function createInitialAmbientHistory(): AmbientHistory {
  return { schemaVersion: 1, seenReactionKeys: [], lastReactionAt: null, lastFocusCompletedAt: null };
}

export function normalizeAmbientHistory(value: unknown): AmbientHistory | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== 1) return null;
  if (!Array.isArray(raw.seenReactionKeys)) return null;
  const keys = raw.seenReactionKeys.filter((key): key is string => typeof key === "string" && key.length > 0);
  const lastReactionAt = isFiniteNumber(raw.lastReactionAt) && raw.lastReactionAt >= 0 ? raw.lastReactionAt : null;
  const lastFocusCompletedAt = isFiniteNumber(raw.lastFocusCompletedAt) && raw.lastFocusCompletedAt >= 0 ? raw.lastFocusCompletedAt : null;
  return { schemaVersion: 1, seenReactionKeys: keys.slice(-20), lastReactionAt, lastFocusCompletedAt };
}

/** 一条完成记录（来自 `timer_history`）到成长事件的映射；不完整记录返回 null。 */
export type CompletionRecord = { kind: string; elapsedSeconds: number; endedAt: number };

export function growthEventFromCompletion(record: CompletionRecord): { id: string; kind: "focus_completed" | "break_completed"; atMs: number; completedSeconds: number } | null {
  if (!record || typeof record !== "object") return null;
  const { kind, elapsedSeconds, endedAt } = record;
  if (typeof kind !== "string") return null;
  if (!isFiniteNumber(elapsedSeconds) || elapsedSeconds <= 0) return null;
  if (!isFiniteNumber(endedAt) || endedAt <= 0) return null;
  if (kind !== "focus" && kind !== "short_break" && kind !== "long_break" && kind !== "break") return null;
  return {
    // 历史行本身没有主键：完成时间 + 类型 + 秒数在同一台机器上足够唯一，
    // 且重启后重新观察到同一行时仍得到同一个 id，保证不重复计入。
    id: `history:${endedAt}:${kind}:${elapsedSeconds}`,
    kind: kind === "focus" ? "focus_completed" : "break_completed",
    atMs: endedAt * 1000,
    completedSeconds: Math.floor(elapsedSeconds),
  };
}
