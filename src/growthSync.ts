/**
 * 成长同步（Wave F）：把“最近完成的专注/休息记录”幂等地并入成长档案。
 *
 * App 在完成一轮专注/休息后回看最近的历史行，把能识别的完成记录逐条并进成长档案，
 * 必要时产出一条庆祝。这段逻辑原本内联在 App.tsx 的 effect 里，与界面、存储和轮询
 * 耦合而无法单测；本模块把它抽成纯函数，接线层只负责读取记录、保存结果和展示庆祝。
 *
 * 不变量（Invariants）：
 * 1. 纯：不读系统时钟、不访问 DOM/存储/网络，也不修改入参（包括 records 数组和其中
 *    每条记录）。每次调用返回新的结果对象；没有新事件时原样保留可用的入参对象。
 * 2. 只认 growthEventFromCompletion 能识别的记录：其余记录（null、缺字段、未知类型、
 *    非正的秒数/结束时间）按 no-op 跳过，绝不抛异常。
 * 3. 顺序即事实：按 records 的给定顺序（旧→新）逐条结算，不按 atMs 重新排序。
 *    timer_history 已经给出顺序，按时间“猜”顺序只会改变能量封顶/扣减的结果。
 * 4. 幂等：appliedEventIds 已含的 id 跳过；整批都被跳过时 applied=false，state 原样
 *    返回。重启后重复观察同一批历史行不会重复计数，也不会重复产出历史庆祝。
 * 5. 去重集合只在确有新事件应用后才裁剪（trimAppliedEventIds），避免在“本轮没有任何
 *    新事件”时把仍待观察的 id 挤掉；只有 applied=true 时调用方才应保存结果。
 * 6. 每个新应用的 focus_completed 把 ambient.lastFocusCompletedAt 更新为它的 atMs
 *    （记录顺序里最后一个生效），其余环境字段（seenReactionKeys、lastReactionAt）
 *    原样保留；本轮没有新专注时 ambient 原样返回，不写入。
 * 7. 一次同步最多产出一条庆祝：对每条新应用的专注事件比较 previous/next，先
 *    celebrationForStageUp、再 celebrationForFirstFocus，保留第一个非空结果；
 *    同一次完成既升级阶段又是首个专注时阶段升级优先。休息完成不改变成长值与专注
 *    次数，因此不参与庆祝判定（与 App 现状一致）。
 * 8. 非法/缺失输入（入参非对象、records 非数组、current/ambient 损坏）不抛异常，返回
 *    安全结果：applied=false、lastFocusAtMs=null、moment=null。可用的 current/ambient
 *    原样保留，不可用的退回空档案/空环境历史，不凭空补造其它字段。
 */

import { GROWTH_SCHEMA_VERSION, applyGrowthEvent, createInitialGrowthState, type GrowthState } from "./growth.ts";
import { celebrationForFirstFocus, celebrationForStageUp, type Celebration } from "./celebrationMoments.ts";
import {
  APPLIED_EVENT_ID_LIMIT,
  createInitialAmbientHistory,
  growthEventFromCompletion,
  trimAppliedEventIds,
  type AmbientHistory,
  type CompletionRecord,
} from "./growthStore.ts";

/** 一次同步的输入：当前档案、环境历史，以及最近观察到的完成记录（旧→新）。 */
export type GrowthSyncInput = {
  current: GrowthState;
  ambient: AmbientHistory;
  records: readonly CompletionRecord[];
};

/** 一次同步的结果；applied=false 时其余字段是原样/空值，调用方不应保存。 */
export type GrowthSyncResult = {
  state: GrowthState;
  ambient: AmbientHistory;
  applied: boolean;
  lastFocusAtMs: number | null;
  moment: Celebration | null; // 一次同步里最多一个，阶段升级优先于首个专注
};

/** 环境历史的 schema 版本，与 growthStore 的 AmbientHistory 保持一致。 */
const AMBIENT_SCHEMA_VERSION = 1 as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isCount(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

/** 时间戳字段：null 或有限非负数；其余视为损坏（与 growthStore.normalizeAmbientHistory 一致）。 */
function isTimestampOrNull(value: unknown): boolean {
  return value === null || (isFiniteNumber(value) && value >= 0);
}

/**
 * 判断 current 是否是一份可用于计算的有效档案。
 * 只校验参与计算/会被写回的字段：growth 必须是非负整数（庆祝按它推导阶段），
 * 计数必须是非负整数，energy 必须有限，appliedEventIds 必须是字符串数组。
 * stage 不参与判定：它只由 growth 推导，损坏的 stage 不能伪造升级，也会在应用事件时重算。
 */
function isUsableGrowthState(value: unknown): value is GrowthState {
  if (!isPlainRecord(value)) return false;
  if (value.schemaVersion !== GROWTH_SCHEMA_VERSION) return false;
  if (!isCount(value.growth)) return false;
  if (!isFiniteNumber(value.energy)) return false;
  if (!isCount(value.focusCompleted)) return false;
  if (!isCount(value.breakCompleted)) return false;
  const ids = value.appliedEventIds;
  return Array.isArray(ids) && ids.every(id => typeof id === "string");
}

/** 判断 ambient 是否是一份可用于写回的有效环境历史；字段规则与持久化规范化一致。 */
function isUsableAmbientHistory(value: unknown): value is AmbientHistory {
  if (!isPlainRecord(value)) return false;
  if (value.schemaVersion !== AMBIENT_SCHEMA_VERSION) return false;
  const keys = value.seenReactionKeys;
  if (!Array.isArray(keys) || !keys.every(key => typeof key === "string")) return false;
  return isTimestampOrNull(value.lastReactionAt) && isTimestampOrNull(value.lastFocusCompletedAt);
}

/**
 * 安全结果：不做任何结算，只把还能用的 current/ambient 原样交回；
 * 缺失或损坏的一侧退回空档案/空环境历史（默认值），所有字段都按契约给出。
 */
function safeResult(current: unknown, ambient: unknown): GrowthSyncResult {
  return {
    state: isUsableGrowthState(current) ? current : createInitialGrowthState(),
    ambient: isUsableAmbientHistory(ambient) ? ambient : createInitialAmbientHistory(),
    applied: false,
    lastFocusAtMs: null,
    moment: null,
  };
}

/**
 * 把最近完成记录幂等地并入成长档案；不修改入参，返回新的结果对象。
 *
 * 逐条应用（记录顺序，旧→新）：
 * - growthEventFromCompletion 无法识别的记录、已应用过的 id：跳过；
 * - 其余事件交给 applyGrowthEvent（它自己再校验一次事件形状），所以不足 1 分钟的
 *   专注完成按 App 现状仍算“本次同步有新记录”，但不计入成长、不记 id、不出庆祝；
 * - 每个生效的专注完成更新 lastFocusAtMs（取记录顺序里最后一个）；
 * - 庆祝只取第一个非空结果：先阶段升级，再首个专注。
 *
 * 整批没有新记录时返回 applied=false 与未裁剪的 current；有则用 trimAppliedEventIds
 * 裁剪去重集合，且保留上限不小于“本次窗口内可识别的记录条数”，保证 7 天回看里
 * 被裁掉的旧 id 不会在下一轮重新计入。ambient 仅在本轮有新专注时写入 lastFocusCompletedAt。
 */
export function growthFromRecords(input: GrowthSyncInput): GrowthSyncResult {
  const raw: unknown = input;
  if (!isPlainRecord(raw)) return safeResult(null, null);

  const currentRaw = raw.current;
  const ambientRaw = raw.ambient;
  const recordsRaw = raw.records;

  // records 不是数组、或 current/ambient 损坏时按“非法/缺失输入”处理，绝不猜。
  if (!isUsableGrowthState(currentRaw) || !isUsableAmbientHistory(ambientRaw) || !Array.isArray(recordsRaw)) {
    return safeResult(currentRaw, ambientRaw);
  }

  const current = currentRaw;
  const ambient = ambientRaw;

  try {
    let state: GrowthState = current;
    let applied = false;
    let lastFocusAtMs: number | null = null;
    let moment: Celebration | null = null;
    // 窗口内可识别的记录条数：去重集合至少要保留这么多，否则 7 天回看会再次
    // 应用被裁掉的旧 id（重度用户单窗口可能超过 200 行）。
    let recognized = 0;

    for (const record of recordsRaw) {
      const event = growthEventFromCompletion(record as CompletionRecord);
      if (event === null) continue;
      recognized += 1;
      if (state.appliedEventIds.includes(event.id)) continue;

      const previous = state;
      state = applyGrowthEvent(state, event);
      applied = true;

      if (event.kind === "focus_completed") {
        lastFocusAtMs = event.atMs;
        if (moment === null) {
          moment = celebrationForStageUp(previous, state) ?? celebrationForFirstFocus(previous, state);
        }
      }
    }

    if (!applied) {
      // 全部跳过：state 保持原样（不裁剪，避免把仍待观察的历史 id 挤掉），也不写 ambient。
      return { state: current, ambient, applied: false, lastFocusAtMs: null, moment: null };
    }

    return {
      state: trimAppliedEventIds(state, Math.max(APPLIED_EVENT_ID_LIMIT, recognized)),
      ambient: lastFocusAtMs === null ? ambient : { ...ambient, lastFocusCompletedAt: lastFocusAtMs },
      applied: true,
      lastFocusAtMs,
      moment,
    };
  } catch {
    // 未受信的记录/历史理论上已被上面的校验挡住；万一仍抛异常，退化成 no-op 而不是崩溃。
    return safeResult(current, ambient);
  }
}
