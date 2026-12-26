/**
 * 成长可见的贴身装饰（Wave B）：把成长快照折叠成脚边装饰层的展示参数。
 *
 * 本模块是桌宠脚边装饰的唯一事实源，配合 GrowthAccents.tsx 使用：即使不打开
 * 设置页或成长面板，用户也能从脚边装饰的形状、数量、大小看出当前成长阶段。
 *
 * 不变量（Invariants）：
 * 1. 纯：不读系统时钟、不调用随机数、不访问 DOM/存储/网络，也不修改入参；
 *    对同一 state 结果确定，每次调用返回新的对象。
 * 2. 阶段与阶段内进度只由 growth.ts 导出的 GROWTH_STAGES / STAGE_THRESHOLDS /
 *    stageForGrowth 推导，本模块不硬编码任何阈值数字（调参只改 growth.ts）。
 * 3. 用户可见文案只有阶段名，来自 lines.ts 的 growthUiLines.stages 表；本模块不新增文案。
 * 4. 安全默认：state 为 null 时返回 sprout、1 个装饰、进度 0、最小缩放；
 *    损坏或不可信的字段（非数值、NaN、抛错的 getter）按 0 处理，不抛异常；
 *    负数与 NaN 贴到 0 并落回 sprout，极大值（含 Infinity）落回最高阶段 fruit。
 */

import { GROWTH_STAGES, STAGE_THRESHOLDS, stageForGrowth } from "./growth.ts";
import type { GrowthStage, GrowthState } from "./growth.ts";
import { growthUiLines } from "./lines.ts";

/** 脚边装饰的形状种类；与成长阶段一一对应，便于以后单独替换某一阶段的美术。 */
export type GrowthAccentKind = "sprout" | "leaf" | "flower" | "fruit";

/** 成长可见装饰层需要的全部展示字段；由父组件取数后原样传给 GrowthAccents。 */
export type GrowthAccent = {
  /** 当前阶段（由累计成长值推导）。 */
  stage: GrowthStage;
  /** 该阶段对应的装饰形状。 */
  kind: GrowthAccentKind;
  /** 脚边摆放几个装饰：1..3，随阶段递增。 */
  count: number;
  /** 装饰整体缩放：0.6..1，sprout 最小。 */
  scale: number;
  /** 阶段显示名，来自 growthUiLines.stages。 */
  label: string;
  /** 当前阶段内进度 0..1（fruit 恒为 1），用于叶片张开或花开的程度。 */
  progress: number;
};

/** 每个阶段对应哪种装饰；阶段 id 与形状一一对应。 */
export const GROWTH_ACCENT_KINDS: Readonly<Record<GrowthStage, GrowthAccentKind>> = Object.freeze({
  sprout: "sprout",
  leaf: "leaf",
  flower: "flower",
  fruit: "fruit",
});

/** 脚边最少摆一个装饰：即使刚冒芽，也要看得见一点成长。 */
export const MIN_ACCENT_COUNT = 1;

/** 脚边最多摆三个装饰；再多会挡住角色本身。 */
export const MAX_ACCENT_COUNT = 3;

/** 每个阶段的装饰整体缩放：sprout 最小（0.6），fruit 最大（1），阶段越高越大。 */
export const ACCENT_SCALES: Readonly<Record<GrowthStage, number>> = Object.freeze({
  sprout: 0.6,
  leaf: 0.75,
  flower: 0.88,
  fruit: 1,
});

/** 阶段在 GROWTH_STAGES 里的序号；未知值（理论上不会出现）退回 0（sprout）。 */
function stageRank(stage: GrowthStage): number {
  const index = GROWTH_STAGES.indexOf(stage);
  return index < 0 ? 0 : index;
}

/** 下一阶段；已是最高阶段（fruit）时为 null。 */
function nextStage(stage: GrowthStage): GrowthStage | null {
  const index = stageRank(stage);
  return index >= GROWTH_STAGES.length - 1 ? null : GROWTH_STAGES[index + 1];
}

/** 该阶段脚边摆几个装饰：序号 + 1，封顶 MAX_ACCENT_COUNT（所以是 1 → 2 → 3 → 3）。 */
function accentCount(stage: GrowthStage): number {
  return Math.min(MAX_ACCENT_COUNT, stageRank(stage) + MIN_ACCENT_COUNT);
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
 * 最高阶段没有下一阈值，恒为 1；负数贴到 0；极大值贴到 1。
 * 与 growthView 的阶段进度规则一致（同一套阈值），保证面板进度条与装饰张开同步。
 */
function stageProgress(growth: number, stage: GrowthStage): number {
  const next = nextStage(stage);
  if (next === null) return 1;
  const floor = STAGE_THRESHOLDS[stage];
  const span = STAGE_THRESHOLDS[next] - floor;
  if (!(span > 0)) return 1;
  return clampUnit((growth - floor) / span);
}

/**
 * 从（可能不受信的）快照里取出可用的成长值；不抛异常。
 * - null、非对象、字段缺失、非数值、NaN、抛错的 getter 一律按 0 处理；
 * - Infinity 保持原样，交给 stageForGrowth 落到最高阶段 fruit（与 growth.ts 一致）。
 * 负数原样返回：stageForGrowth 与 clampUnit 都会把它收敛到 sprout / 进度 0。
 */
function normalizeGrowth(state: GrowthState | null): number {
  if (state === null || typeof state !== "object") return 0;
  try {
    const value = (state as { readonly growth?: unknown }).growth;
    if (typeof value !== "number" || Number.isNaN(value)) return 0;
    return value;
  } catch {
    return 0;
  }
}

/** 从纯成长快照生成脚边装饰参数；不修改 state，也不依赖当前时间。 */
export function growthAccent(state: GrowthState | null): GrowthAccent {
  const growth = normalizeGrowth(state);
  // 阶段由 growth.ts 的唯一事实源推导（stageForGrowth 已处理负数与 NaN），
  // 这里不再对成长值做第二次解释。
  const stage = stageForGrowth(growth);
  return {
    stage,
    kind: GROWTH_ACCENT_KINDS[stage],
    count: accentCount(stage),
    scale: ACCENT_SCALES[stage],
    label: growthUiLines.stages[stage],
    progress: stageProgress(growth, stage),
  };
}
