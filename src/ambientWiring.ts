/**
 * W2-04 环境反应适配层：把应用状态汇总成 `evaluateAmbient` 的输入，把反应 id 映射
 * 到 `ambientUiLines` 已登记文案，并提供有界的“已展示去重键”列表。
 *
 * 纯函数：不读系统时钟、不读写存储 / DOM、不修改入参。时间由 `now` 注入。
 * 非法输入由 ambient.ts 自己 fail-closed 返回 null；本层不抛异常。
 *
 * 与 ambient.ts 的链路：
 * 1. `ambientCandidate(sources)` 调用 `evaluateAmbient`，返回单个最高优先级反应或 null；
 * 2. 展示后把 `reaction.dedupeKey` 交给 `rememberReaction`，把新列表持久化到
 *    状态存储（见 stateStore.ts），下次调用时作为 `seenReactionKeys` 传回；
 * 3. `ambientBubble(reaction)` 从 `ambientUiLines` 取已登记短句；缺键返回 null。
 *
 * 与 `CompanionEffects.ambient` 的配合（由 lead 接线）：
 * `ambientCandidate({ mode: assessment.mode, suppressed: !assessment.effects.ambient, ... })`。
 * 这样静默专注、硬闸门、安静时段、打盹和“提醒优先”都会在适配层外被抑制。
 */

import { evaluateAmbient, type AmbientInput, type AmbientMode, type AmbientReaction } from "./ambient.ts";
import { ambientUiLines } from "./lines.ts";

/**
 * 应用侧的环境反应输入视图，与 ambient.ts 的 `AmbientInput` 同构。
 * 额外字段会被适配层忽略，不会触发 ambient 的未知字段 fail-closed。
 */
export type AmbientSources = {
  /** 注入的当前本地时间（必须是有效 Date；不读系统时钟）。 */
  now: Date;
  /** companion 决策模式；`hidden` 可由 `suppressed` 表达。 */
  mode: AmbientMode;
  /** 硬抑制（全屏、隐藏、安静时段、打盹、提醒优先等）；默认 false。 */
  suppressed?: boolean;
  focusCount?: number;
  breakCount?: number;
  lastFocusCompletedAt?: Date | number | null;
  lastReactionAt?: Date | number | null;
  seenReactionKeys?: readonly string[];
};

/** 已展示反应键的默认上限；超出后丢弃最旧的键。 */
export const AMBIENT_REACTION_HISTORY_LIMIT = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 评估一次环境反应。非法或未命中的输入返回 null（由 ambient.ts 的规则决定），
 * 调用方必须把 null 当作“这次不给反应”，不能当作错误。
 */
export function ambientCandidate(sources: AmbientSources): AmbientReaction | null {
  const source: unknown = sources;
  if (!isRecord(source)) return null;

  // 只挑选已知字段，避免 App 状态里的无关字段触发 ambient 的未知字段 fail-closed。
  const input: AmbientInput = {
    now: source.now as Date,
    mode: source.mode as AmbientMode,
  };
  if (source.suppressed !== undefined) input.suppressed = source.suppressed as boolean;
  if (source.focusCount !== undefined) input.focusCount = source.focusCount as number;
  if (source.breakCount !== undefined) input.breakCount = source.breakCount as number;
  if (source.lastFocusCompletedAt !== undefined) {
    input.lastFocusCompletedAt = source.lastFocusCompletedAt as Date | number | null;
  }
  if (source.lastReactionAt !== undefined) {
    input.lastReactionAt = source.lastReactionAt as Date | number | null;
  }
  if (source.seenReactionKeys !== undefined) {
    input.seenReactionKeys = source.seenReactionKeys as readonly string[];
  }
  return evaluateAmbient(input);
}

/**
 * 把反应映射成已登记的用户可见短句；null（没有候选）、未知 id、缺键或非字符串值
 * 都返回 null。本模块自身不包含任何裸中文文案。
 */
export function ambientBubble(reaction: AmbientReaction | null): string | null {
  if (reaction === null || typeof reaction !== "object") return null;
  const id: unknown = (reaction as { id?: unknown }).id;
  if (typeof id !== "string" || id.length === 0) return null;
  if (!Object.prototype.hasOwnProperty.call(ambientUiLines, id)) return null;
  const line: unknown = ambientUiLines[id];
  return typeof line === "string" ? line : null;
}

function isValidHistoryKey(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function normalizeHistoryLimit(limit: unknown): number {
  return typeof limit === "number" && Number.isSafeInteger(limit) && limit >= 1
    ? limit
    : AMBIENT_REACTION_HISTORY_LIMIT;
}

/**
 * 返回新的已展示键列表：保留入参中合法的非空字符串键，把 reaction 的 dedupeKey
 * 视为最近一次（重复出现时移动到末尾），去重后只保留最近 `limit` 个（默认 20）。
 * 不修改 `shown` 或 `reaction`；非法条目 / 非法 limit / 非数组 shown 都安全降级。
 */
export function rememberReaction(
  shown: readonly string[],
  reaction: AmbientReaction | null,
  limit: number = AMBIENT_REACTION_HISTORY_LIMIT,
): string[] {
  const cap = normalizeHistoryLimit(limit);

  const rawShown: unknown = shown;
  const source: readonly unknown[] = Array.isArray(rawShown) ? rawShown : [];
  const keys: string[] = [];
  for (const value of source) {
    if (isValidHistoryKey(value)) keys.push(value);
  }

  const rawReaction: unknown = reaction;
  if (rawReaction !== null && typeof rawReaction === "object") {
    const dedupeKey: unknown = (rawReaction as { dedupeKey?: unknown }).dedupeKey;
    if (isValidHistoryKey(dedupeKey)) keys.push(dedupeKey);
  }

  // 从后往前保留每个键最近的一次出现，再反转回“最旧 → 最新”的顺序。
  const seen = new Set<string>();
  const recent: string[] = [];
  for (let index = keys.length - 1; index >= 0; index -= 1) {
    const key = keys[index];
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(key);
  }
  recent.reverse();
  return recent.slice(Math.max(0, recent.length - cap));
}
