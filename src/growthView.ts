/**
 * 成长小院面板的展示视图（W-A 接线层）：把 W1-01 的纯成长快照折叠成只读展示数据。
 *
 * 约定：
 * 1. 纯：不读系统时钟、不访问 DOM/存储/网络，也不修改入参；同一 state 的结果确定，
 *    每次调用返回新对象。
 * 2. 阶段与进度只由 growth.ts 导出的 GROWTH_STAGES / STAGE_THRESHOLDS / stageForGrowth
 *    推导，本模块不硬编码任何阈值数字（调参只改 growth.ts）。
 * 3. 用户可见文案全部来自 lines.ts 的 growthUiLines 表；本模块不新增文案。
 * 4. state 为 null 时返回安全默认：sprout、进度 0、不提示休息、文案用 empty。
 */

import {
  GROWTH_STAGES,
  INITIAL_ENERGY,
  MAX_ENERGY,
  MIN_ENERGY,
  STAGE_THRESHOLDS,
  stageForGrowth,
} from "./growth.ts";
import type { GrowthStage, GrowthState } from "./growth.ts";
import { growthUiLines } from "./lines.ts";

/**
 * 低精力阈值：全新档案初始能量的一半（INITIAL_ENERGY = 60 → 30）。
 * needsRest 在 energy <= 该阈值时为 true；调参只需改 growth.ts 的 INITIAL_ENERGY。
 */
export const LOW_ENERGY_THRESHOLD = INITIAL_ENERGY / 2;

/** 成长小院面板需要的全部展示字段；由父组件取数后原样传给它。 */
export type GrowthView = {
  /** 当前阶段（由累计成长值推导）。 */
  stage: GrowthStage;
  /** 阶段显示名，来自 growthUiLines.stages。 */
  stageLabel: string;
  /** 阶段说明，来自 growthUiLines.stageNotes。 */
  stageNote: string;
  /** 当前阶段内进度 0..1；fruit 阶段恒为 1。 */
  progress: number;
  /** 下一阶段；已是最高阶段（fruit）时为 null。 */
  nextStage: GrowthStage | null;
  /** 下一阶段显示名；已是最高阶段时为 null。 */
  nextStageLabel: string | null;
  /** 当前精力，限制在 [MIN_ENERGY, MAX_ENERGY]。 */
  energy: number;
  /** 精力是否偏低（<= LOW_ENERGY_THRESHOLD）。 */
  needsRest: boolean;
  /** 精力提示：低精力 → energyLow；否则 energyFull；state 为 null → empty。 */
  energyNote: string;
  /** 进度条标签，来自 growthUiLines.labels.growth。 */
  growthLabel: string;
  /** 精力条标签，来自 growthUiLines.labels.energy。 */
  energyLabel: string;
};

/** 阶段表里的显示名；集成方需要单独取某个阶段的文案时用它，避免硬编码。 */
export function growthStageLabel(stage: GrowthStage): string {
  return growthUiLines.stages[stage];
}

/** 阶段表里的说明；与 growthStageLabel 同源，避免硬编码。 */
export function growthStageNote(stage: GrowthStage): string {
  return growthUiLines.stageNotes[stage];
}

/** 下一阶段；已是最高阶段（或未知阶段）时返回 null。 */
export function nextGrowthStage(stage: GrowthStage): GrowthStage | null {
  const index = GROWTH_STAGES.indexOf(stage);
  if (index < 0 || index >= GROWTH_STAGES.length - 1) return null;
  return GROWTH_STAGES[index + 1];
}

/** 把数值收进 0..1；NaN 视为 0，超出上下界时贴边。 */
function clampUnit(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * 阶段内进度：以当前阶段阈值为起点、下一阶段阈值为终点。
 * 最高阶段没有下一阈值，恒为 1；负数/NaN 成长值视为 0；极大值贴到 1。
 */
function stageProgress(growth: number, stage: GrowthStage): number {
  const next = nextGrowthStage(stage);
  if (next === null) return 1;
  const floor = STAGE_THRESHOLDS[stage];
  const span = STAGE_THRESHOLDS[next] - floor;
  if (!(span > 0)) return 1;
  const current = growth - floor;
  if (!Number.isFinite(current)) return clampUnit(current);
  return clampUnit(current / span);
}

/** 把精力收进 [MIN_ENERGY, MAX_ENERGY]；不可用数值（NaN）退回初始能量。 */
function clampEnergy(energy: number): number {
  const clamped = Math.min(MAX_ENERGY, Math.max(MIN_ENERGY, energy));
  return Number.isNaN(clamped) ? INITIAL_ENERGY : clamped;
}

/** 从纯成长快照生成展示视图；不修改 state，也不依赖当前时间。 */
export function growthView(state: GrowthState | null): GrowthView {
  if (state === null) {
    const next = nextGrowthStage("sprout");
    return {
      stage: "sprout",
      stageLabel: growthStageLabel("sprout"),
      stageNote: growthStageNote("sprout"),
      progress: 0,
      nextStage: next,
      nextStageLabel: next === null ? null : growthStageLabel(next),
      energy: INITIAL_ENERGY,
      needsRest: false,
      energyNote: growthUiLines.empty,
      growthLabel: growthUiLines.labels.growth,
      energyLabel: growthUiLines.labels.energy,
    };
  }

  // 阶段与阶段内进度都交给 growth.ts 的唯一事实源推导（stageForGrowth 已处理
  // 负数、NaN 与 Infinity），这里不再对成长值做第二次解释。
  const stage = stageForGrowth(state.growth);
  const next = nextGrowthStage(stage);
  const energy = clampEnergy(state.energy);
  const needsRest = energy <= LOW_ENERGY_THRESHOLD;

  return {
    stage,
    stageLabel: growthStageLabel(stage),
    stageNote: growthStageNote(stage),
    progress: stageProgress(state.growth, stage),
    nextStage: next,
    nextStageLabel: next === null ? null : growthStageLabel(next),
    energy,
    needsRest,
    energyNote: needsRest ? growthUiLines.energyLow : growthUiLines.energyFull,
    growthLabel: growthUiLines.labels.growth,
    energyLabel: growthUiLines.labels.energy,
  };
}
