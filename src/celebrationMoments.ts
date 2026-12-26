/**
 * 一次性庆祝（W-B 界面层）：把成长快照的前后差异折叠成可展示的庆祝数据。
 *
 * 约定：
 * 1. 纯：不读系统时钟、不访问 DOM/存储/网络，也不修改入参；同一组入参结果确定，
 *    每次调用返回新对象。
 * 2. 文案只来自 lines.ts 已登记的 growthUiLines / celebrationUiLines，本模块不新增文案。
 * 3. 阶段只由 growth.ts 的 stageForGrowth 从 growth 推导：previous 携带的 stage
 *    字段即使被篡改也不参与比较，避免损坏的持久化数据触发假的升级。
 * 4. previous 为 null 表示“没有历史”：阶段升级与首个专注都不触发。
 * 5. 入参可能来自未受信的持久化数据：NaN、Infinity、负成长值、缺失或非整数的
 *    专注次数一律视为无效，返回 null 而不是抛异常。
 * 6. 同一次完成既升级阶段又是首个专注时，两个函数都会各自返回结果；优先级由
 *    调用方决定：升级阶段是更大的里程碑，接线层应先查 celebrationForStageUp，
 *    没有再查 celebrationForFirstFocus，保证一次完成最多只展示一个浮层。
 */

import { GROWTH_STAGES, stageForGrowth, type GrowthStage, type GrowthState } from "./growth.ts";
import { celebrationUiLines, growthUiLines } from "./lines.ts";

/** 一次可展示的庆祝；title / body 均已从登记表取好，组件不再拼文案。 */
export type Celebration = {
  /** 庆祝类型：阶段升级或首个专注完成。 */
  kind: "stage_up" | "first_focus";
  /** 触发时的新阶段（由 next.growth 推导）。 */
  stage: GrowthStage;
  /** 新阶段显示名，来自 growthUiLines.stages。 */
  title: string;
  /** 阶段升级正文（celebrationUiLines.stageUpBodies）或首个专注正文（firstFocus）。 */
  body: string;
};

/**
 * 阶段升级正文表。sprout 没有登记正文（它既是初始阶段，也不可能作为“升级”目标），
 * 所以让缺失键走 null 分支，而不是硬编码一段文案。
 */
const STAGE_UP_BODIES: Partial<Record<GrowthStage, string>> = celebrationUiLines.stageUpBodies;

/** 读回有效的累计成长值；负数、NaN、Infinity 或缺失字段都视为损坏数据。 */
function validGrowth(state: GrowthState | null): number | null {
  if (state === null || typeof state !== "object") return null;
  const growth = state.growth;
  if (typeof growth !== "number" || !Number.isFinite(growth) || growth < 0) return null;
  return growth;
}

/** 读回有效的已完成专注次数；缺失、负数、小数与 NaN 都视为损坏数据。 */
function validFocusCompleted(state: GrowthState | null): number | null {
  if (state === null || typeof state !== "object") return null;
  const count = state.focusCompleted;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return null;
  return count;
}

/** 由有效成长值推导阶段；入参损坏时返回 null。 */
function stageOf(state: GrowthState | null): GrowthStage | null {
  const growth = validGrowth(state);
  return growth === null ? null : stageForGrowth(growth);
}

/** 阶段的高低顺序来自 growth.ts 的 GROWTH_STAGES，本模块不硬编码阶段顺序。 */
function stageRank(stage: GrowthStage): number {
  return GROWTH_STAGES.indexOf(stage);
}

/**
 * 阶段升级庆祝：只有 next 的阶段严格高于 previous 的阶段时才触发。
 * 一次跨过多个阈值（例如 leaf → fruit）直接取最高阶段，stage 字段即新阶段。
 * previous 为 null（首次有历史）或任一入参损坏时返回 null；stage=sprout 没有正文，
 * 因此也不会返回升级庆祝。
 */
export function celebrationForStageUp(previous: GrowthState | null, next: GrowthState): Celebration | null {
  const nextStage = stageOf(next);
  if (nextStage === null) return null;

  const previousStage = stageOf(previous);
  if (previousStage === null) return null;
  if (stageRank(nextStage) <= stageRank(previousStage)) return null;

  const body = STAGE_UP_BODIES[nextStage];
  if (typeof body !== "string") return null;

  return {
    kind: "stage_up",
    stage: nextStage,
    title: growthUiLines.stages[nextStage],
    body,
  };
}

/**
 * 首个专注庆祝：仅当 previous 确实记录过 0 次专注、且 next 已有至少 1 次完成时触发。
 * previous 为 null 表示没有历史，不触发；计数损坏（缺失、负数、小数、NaN）时返回 null。
 * 第一个专注恰好也让阶段前进时本函数同样返回结果，调用方按文件头的优先级择一展示。
 */
export function celebrationForFirstFocus(previous: GrowthState | null, next: GrowthState): Celebration | null {
  const nextStage = stageOf(next);
  if (nextStage === null) return null;

  const previousCount = validFocusCompleted(previous);
  const nextCount = validFocusCompleted(next);
  if (previousCount === null || nextCount === null) return null;
  if (previousCount !== 0 || nextCount < 1) return null;

  return {
    kind: "first_focus",
    stage: nextStage,
    title: growthUiLines.stages[nextStage],
    body: celebrationUiLines.firstFocus,
  };
}
