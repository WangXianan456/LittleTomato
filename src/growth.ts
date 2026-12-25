/**
 * 小番茄成长内核（W1-01）：专注生长、休息回能、不惩罚。
 *
 * 这是后续成长界面与持久化共用的纯逻辑事实源。事件由 W2 在专注/休息真正完成后
 * 写入；本模块不负责计时、采集、落库、文案或界面。
 *
 * 不变量（Invariants）：
 * 1. 纯：不读系统时钟、不调用随机数、不访问 DOM/存储/网络，也不修改入参；
 *    对同一 state 和 event，结果确定，并返回新的对象。
 * 2. 事件驱动：只有有效且未应用过的完成事件才改变状态；非法事件、重复 id 都按
 *    no-op 处理。模型只认识 focus_completed（专注完成）与 break_completed（休息完成）
 *    两种 kind；跳过、中断或时间流逝没有对应事件，因此不会造成任何扣减。
 * 3. 成长只增不减：专注完成按完成整分钟数增加成长值（GROWTH_PER_FOCUS_MINUTE）；
 *    成长值非负且被限制在安全整数范围内；阶段由 stageForGrowth(growth) 唯一决定，
 *    是“已跨过的最高阈值”，所以阶段随成长单调前进，不会掉级。
 * 4. 能量始终在 [MIN_ENERGY, MAX_ENERGY] 内：专注完成按完成分钟数消耗少量能量
 *    （FOCUS_ENERGY_COST_PER_MINUTE），休息完成恢复固定能量（BREAK_ENERGY_GAIN）。
 *    能量为 0 时仍可正常完成专注并获得全部成长，不降级、不失败、不死亡。
 * 5. 没有时间衰减：atMs 只参与批量重放的排序，不参与任何收益计算；时间间隔、
 *    跳过、中断、长期不用都不会降低成长值或能量，也没有死亡、断签、惩罚字段。
 * 6. 去重与顺序无关：appliedEventIds 按 id 幂等去重；growthFromEvents 先按
 *    (atMs, id, kind, completedSeconds) 做确定性排序再重放，同一事件集合无论输入
 *    顺序如何结果一致，重复 id 只计一次。
 * 7. 数值安全：非有限、负数或缺失字段的事件被忽略；单条专注最多计入
 *    MAX_CREDITED_FOCUS_SECONDS 秒，成长值封顶 MAX_GROWTH，不会产生 NaN 或 Infinity。
 *
 * 下方初始能量、消耗/恢复量与阶段阈值是 W1 的保守初始值，导出供 W2 依据真实使用
 * 调参；调参时必须保留以上不变量（尤其是 0 能量仍可专注、成长与阶段不下降）。
 */

/** 成长状态结构的 schema 版本，供 W2 持久化时迁移/校验。 */
export const GROWTH_SCHEMA_VERSION = 1 as const;

/** 成长阶段的稳定英文 id，按从低到高的顺序排列；中文展示文案由 W2 登记到 lines.ts。 */
export const GROWTH_STAGES = ["sprout", "leaf", "flower", "fruit"] as const;

export type GrowthStage = (typeof GROWTH_STAGES)[number];

/**
 * 进入每个阶段所需的最低累计成长值。
 * 阶段是“已跨过的最高阈值”：成长值到达或超过阈值就进入该阶段。
 */
export const STAGE_THRESHOLDS: Readonly<Record<GrowthStage, number>> = Object.freeze({
  sprout: 0,
  leaf: 30,
  flower: 90,
  fruit: 240,
});

/** 全新档案的初始能量。 */
export const INITIAL_ENERGY = 60;
/** 能量下限；专注消耗不会越过它。 */
export const MIN_ENERGY = 0;
/** 能量上限；休息恢复不会越过它。 */
export const MAX_ENERGY = 100;
/** 每个完成的专注整分钟累积的成长值。 */
export const GROWTH_PER_FOCUS_MINUTE = 1;
/**
 * 每个完成的专注整分钟消耗的能量。
 * 25 分钟专注约消耗 5 点；单次消耗向上取整，保证至少 1 点且不会出现小数。
 */
export const FOCUS_ENERGY_COST_PER_MINUTE = 0.2;
/** 每完成一次休息恢复的能量（固定值，与休息秒数无关）。 */
export const BREAK_ENERGY_GAIN = 12;
/** 单条专注事件最多计入的完成秒数，避免异常/极大时长把成长值无限放大。 */
export const MAX_CREDITED_FOCUS_SECONDS = 4 * 60 * 60;
/** 累计成长值的上限；到达后不再增加，始终保持有限且安全。 */
export const MAX_GROWTH = Number.MAX_SAFE_INTEGER;

/** 本模型认识的完成事件种类（稳定英文 id）。 */
export const GROWTH_EVENT_KINDS = ["focus_completed", "break_completed"] as const;

export type GrowthEventKind = (typeof GROWTH_EVENT_KINDS)[number];

/**
 * 一条“已完成”的专注或休息事实，由 W2 持久化层在真正完成后写入。
 * - id：唯一标识，用于幂等去重（重复 id 只处理一次）
 * - kind：focus_completed | break_completed
 * - atMs：完成时间（毫秒时间戳），只用于排序；与上一次事件的时间间隔不参与计算
 * - completedSeconds：完成秒数。专注按整分钟计入成长并消耗能量（单条最多计入
 *   MAX_CREDITED_FOCUS_SECONDS 秒）；休息只需正秒数即可恢复固定能量。
 */
export type GrowthEvent = {
  readonly id: string;
  readonly kind: GrowthEventKind;
  readonly atMs: number;
  readonly completedSeconds: number;
};

/** 可 JSON 序列化的成长快照（单一事实源）。 */
export type GrowthState = {
  readonly schemaVersion: typeof GROWTH_SCHEMA_VERSION;
  /** 累计成长值（整数，只增不减）。 */
  readonly growth: number;
  /** 当前能量，始终位于 [MIN_ENERGY, MAX_ENERGY]。 */
  readonly energy: number;
  /** 由 growth 推导出的阶段，始终等于 stageForGrowth(growth)。 */
  readonly stage: GrowthStage;
  /** 已计入的完成专注次数。 */
  readonly focusCompleted: number;
  /** 已计入的完成休息次数。 */
  readonly breakCompleted: number;
  /** 已应用事件 id 的去重集合（按字典序排序，便于确定性比较与序列化）。 */
  readonly appliedEventIds: readonly string[];
};

/** 全新的空档案：成长值 0、初始能量、发芽（sprout）、没有任何已应用事件。 */
export const INITIAL_GROWTH_STATE: GrowthState = Object.freeze({
  schemaVersion: GROWTH_SCHEMA_VERSION,
  growth: 0,
  energy: INITIAL_ENERGY,
  stage: "sprout" as const,
  focusCompleted: 0,
  breakCompleted: 0,
  appliedEventIds: Object.freeze([] as string[]),
});

/** 返回一份全新的空档案；每次调用都得到独立对象，可安全交给调用方继续持有。 */
export function createInitialGrowthState(): GrowthState {
  return { ...INITIAL_GROWTH_STATE, appliedEventIds: [] };
}

/**
 * 根据累计成长值返回阶段。阶段是“已跨过阈值的最高档”，所以：
 * - 阈值边界为闭区间：growth >= 阈值即进入该阶段；
 * - 极大值或 Infinity 落回最高阶段 fruit，不会产生越界阶段；
 * - 负数或 NaN 视为尚未成长，返回 sprout；
 * - 一次跨过多个阈值时直接取最高已跨阶段（阶段由 growth 唯一决定，不会回退）。
 * 纯函数：不修改任何状态，可用于从持久化快照重新推导 stage。
 */
export function stageForGrowth(growth: number): GrowthStage {
  let stage: GrowthStage = "sprout";
  for (const candidate of GROWTH_STAGES) {
    if (growth >= STAGE_THRESHOLDS[candidate]) stage = candidate;
  }
  return stage;
}

/**
 * 运行时事件形状校验（传入值可能来自未受信的持久化数据）。
 * 要求：id 为非空字符串（至少一个非空白字符）、kind 为稳定枚举、
 * atMs 为有限数、completedSeconds 为有限正数。额外字段被忽略。
 */
export function isGrowthEvent(value: unknown): value is GrowthEvent {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const { id, kind, atMs, completedSeconds } = candidate;
  return (
    typeof id === "string" &&
    id.trim().length > 0 &&
    typeof kind === "string" &&
    (GROWTH_EVENT_KINDS as readonly string[]).includes(kind) &&
    typeof atMs === "number" &&
    Number.isFinite(atMs) &&
    typeof completedSeconds === "number" &&
    Number.isFinite(completedSeconds) &&
    completedSeconds > 0
  );
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function addAppliedEventId(ids: readonly string[], id: string): readonly string[] {
  return [...ids, id].sort(compareText);
}

/** 单条专注可计入的整分钟数：过小按 0，极大值按 MAX_CREDITED_FOCUS_SECONDS 截断。 */
function creditedFocusMinutes(completedSeconds: number): number {
  const capped = Math.min(completedSeconds, MAX_CREDITED_FOCUS_SECONDS);
  return Math.floor(capped / 60);
}

/** 一条专注消耗的能量：按完成分钟数向上取整，余额不足时只扣到 MIN_ENERGY。 */
function focusEnergyCost(minutes: number): number {
  return Math.ceil(minutes * FOCUS_ENERGY_COST_PER_MINUTE);
}

function copyState(state: GrowthState): GrowthState {
  return { ...state, appliedEventIds: [...state.appliedEventIds] };
}

/**
 * 应用一条完成事件，返回新状态；不修改 state 或 event。
 *
 * - 非法事件（isGrowthEvent 为 false）或已应用过的 id：返回内容相同的新对象，不重复计数。
 * - focus_completed：按整分钟累积成长值（不足 1 分钟的异常完成事件不计数、不扣能量、
 *   不记 id），并按完成分钟数消耗能量（余额不足只扣到 0，不影响成长与专注）。
 *   growth += floor(min(completedSeconds, MAX_CREDITED_FOCUS_SECONDS) / 60) * GROWTH_PER_FOCUS_MINUTE；
 *   energy = max(MIN_ENERGY, energy - ceil(minutes * FOCUS_ENERGY_COST_PER_MINUTE))。
 * - break_completed：只恢复 BREAK_ENERGY_GAIN 并封顶 MAX_ENERGY，成长值和阶段不变。
 * - appliedEventIds 保持字典序，用于后续调用的幂等去重。
 *
 * 单条 reducer 按调用顺序结算能量（封顶/扣到 0 与顺序有关）。若事件可能乱序，
 * 请使用 growthFromEvents 对整批事件做确定性排序重放。
 */
export function applyGrowthEvent(state: GrowthState, event: GrowthEvent): GrowthState {
  const next = copyState(state);
  if (!isGrowthEvent(event)) return next;
  if (state.appliedEventIds.includes(event.id)) return next;

  if (event.kind === "focus_completed") {
    const minutes = creditedFocusMinutes(event.completedSeconds);
    if (minutes === 0) return next;

    const gainedGrowth = minutes * GROWTH_PER_FOCUS_MINUTE;
    const growth = Math.min(MAX_GROWTH, state.growth + gainedGrowth);
    const energy = Math.max(MIN_ENERGY, Math.min(MAX_ENERGY, state.energy - focusEnergyCost(minutes)));
    return {
      ...next,
      growth,
      energy,
      stage: stageForGrowth(growth),
      focusCompleted: state.focusCompleted + 1,
      appliedEventIds: addAppliedEventId(state.appliedEventIds, event.id),
    };
  }

  const energy = Math.min(MAX_ENERGY, Math.max(MIN_ENERGY, state.energy + BREAK_ENERGY_GAIN));
  return {
    ...next,
    energy,
    stage: stageForGrowth(state.growth),
    breakCompleted: state.breakCompleted + 1,
    appliedEventIds: addAppliedEventId(state.appliedEventIds, event.id),
  };
}

/** 批量重放的确定性顺序：atMs、id、kind、completedSeconds 依次升序。 */
function compareGrowthEvents(a: GrowthEvent, b: GrowthEvent): number {
  if (a.atMs !== b.atMs) return a.atMs < b.atMs ? -1 : 1;
  const byId = compareText(a.id, b.id);
  if (byId !== 0) return byId;
  const byKind = compareText(a.kind, b.kind);
  if (byKind !== 0) return byKind;
  return a.completedSeconds < b.completedSeconds ? -1 : a.completedSeconds > b.completedSeconds ? 1 : 0;
}

/**
 * 从空档案开始重放一批完成事件，返回最终状态；不修改输入数组或事件对象。
 * 非法事件被忽略；合法事件先按 (atMs, id, kind, completedSeconds) 确定性排序，
 * 再交给 applyGrowthEvent 逐条应用。因此同一事件集合无论输入顺序如何，结果相同；
 * 相同 id 的事件（即使内容冲突）只按排序后的第一条生效一次。
 * 不具备数组形态的输入返回空档案，不抛异常。
 */
export function growthFromEvents(events: readonly GrowthEvent[]): GrowthState {
  if (!Array.isArray(events)) return createInitialGrowthState();
  const ordered = [...events].filter(isGrowthEvent).sort(compareGrowthEvents);
  let state = createInitialGrowthState();
  for (const event of ordered) state = applyGrowthEvent(state, event);
  return state;
}
