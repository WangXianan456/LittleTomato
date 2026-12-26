/**
 * 统计页“成长摘要”的纯映射（Wave C）。
 *
 * 把持久化的成长快照折叠成设置窗口“统计”页卡片需要的只读数据与文案：
 * - 纯：不读系统时钟、不访问 DOM / 存储 / 网络，也不修改入参；同一 state 每次返回
 *   新的独立对象。
 * - 阶段只由 growth.ts 的 stageForGrowth(growth) 推导，不信任快照里可能被手工改坏的
 *   stage；阶段名与说明只来自 lines.ts 的 growthUiLines，本模块不新增用户可见文案。
 * - state 为 null 或结构损坏时返回安全默认（sprout、0 计数、初始能量、0 成长），
 *   不抛异常：存档可能来自旧版本、损坏文件或手工编辑。
 * - 能量收进 [MIN_ENERGY, MAX_ENERGY]，needsRest 与成长小院面板共用同一个低精力阈值
 *   （growthView.ts 的 LOW_ENERGY_THRESHOLD = INITIAL_ENERGY / 2），避免两处规则漂移。
 *
 * 休息分钟（restMinutes）的展示规则：
 * GrowthState 只记录“完成休息次数”，不记录每次休息的实际秒数，因此无法还原真实的
 * 休息分钟数；用次数乘一个猜测的时长会制造不存在的数字，所以这里恒为 0，仅作为
 * 卡片未来展示用的占位字段。若未来的成长快照增加休息秒数，应改为按秒数求和。
 */

import { INITIAL_ENERGY, MAX_ENERGY, MIN_ENERGY, stageForGrowth } from "./growth.ts";
import type { GrowthStage, GrowthState } from "./growth.ts";
import { LOW_ENERGY_THRESHOLD } from "./growthView.ts";
import { growthUiLines } from "./lines.ts";

/** 统计页成长摘要卡片需要的全部展示字段；由父组件取数后原样传给 GrowthStatsCard。 */
export type GrowthStats = {
  /** 阶段显示名，来自 growthUiLines.stages。 */
  stageLabel: string;
  /** 阶段说明，来自 growthUiLines.stageNotes。 */
  stageNote: string;
  /** 已计入的完成专注次数。 */
  focusCount: number;
  /** 已计入的完成休息次数。 */
  breakCount: number;
  /** 当前精力，始终位于 [MIN_ENERGY, MAX_ENERGY]。 */
  energy: number;
  /** 累计成长值；只增不减（损坏值按 0 处理）。 */
  growth: number;
  /** 由 breakCount 推导的休息分钟；无法从未知时长推导时为 0（规则见文件头注释）。 */
  restMinutes: number;
  /** 精力是否偏低（<= LOW_ENERGY_THRESHOLD），与成长小院面板一致。 */
  needsRest: boolean;
  /** 成长与精力的显示标签，来自 growthUiLines.labels。 */
  labels: { growth: string; energy: string };
};

/** 有限数才算可用；其余（含 NaN / Infinity / 非数字）返回 fallback。 */
function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** 计数字段：有限、非负的整数；非法值按 0，避免出现负计数或小数。 */
function countOr(value: unknown): number {
  const count = finiteOr(value, 0);
  return Math.max(0, Math.floor(count));
}

/**
 * 精力：NaN / 非数字退回初始能量；±Infinity 与超界值贴到上下界。
 * 与 growthView.ts 的 clampEnergy 保持同样的取值规则。
 */
function energyOr(value: unknown): number {
  if (typeof value !== "number" || Number.isNaN(value)) return INITIAL_ENERGY;
  return Math.min(MAX_ENERGY, Math.max(MIN_ENERGY, value));
}

/** 成长值：有限、非负的整数；非法值按 0（阶段随之为 sprout）。 */
function growthOr(value: unknown): number {
  const growth = finiteOr(value, 0);
  return Math.max(0, Math.floor(growth));
}

/** 用已校验的数值组装一份全新的展示数据；labels 每次都是新对象。 */
function buildStats(stage: GrowthStage, focusCount: number, breakCount: number, energy: number, growth: number): GrowthStats {
  return {
    stageLabel: growthUiLines.stages[stage],
    stageNote: growthUiLines.stageNotes[stage],
    focusCount,
    breakCount,
    energy,
    growth,
    // 见文件头“休息分钟”规则：快照里没有休息时长，不能由次数估算。
    restMinutes: 0,
    needsRest: energy <= LOW_ENERGY_THRESHOLD,
    labels: { growth: growthUiLines.labels.growth, energy: growthUiLines.labels.energy },
  };
}

/**
 * 从成长快照生成统计页摘要；不修改 state，也不依赖当前时间。
 * state 为 null（还没读到存档）或结构损坏时返回安全默认值，绝不抛异常。
 */
export function growthStats(state: GrowthState | null): GrowthStats {
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    return buildStats("sprout", 0, 0, INITIAL_ENERGY, 0);
  }
  const raw = state as unknown as Record<string, unknown>;
  const growth = growthOr(raw.growth);
  return buildStats(
    stageForGrowth(growth),
    countOr(raw.focusCompleted),
    countOr(raw.breakCompleted),
    energyOr(raw.energy),
    growth,
  );
}
