/**
 * W1-04 环境与行为反应规则（纯函数）。
 *
 * 模块只负责“现在是否值得给一次温和反应”：根据调用方注入的本地时间、
 * 累计完成次数、上次完成专注的时间、上次反应时间与已展示过的去重键，
 * 返回一个最高优先级反应或 null。W1 不包含任何用户可见文案，最终台词由
 * W2 用 id 去 src/lines.ts 登记后使用。
 *
 * 边界：
 * - now 是唯一的“当前时间”来源；只在它上面读取本地日历字段（时、日），
 *   不读取系统时钟，不修改入参，不产生随机数、网络、DOM 或存储访问。
 * - 输入字段缺失、类型非法或有未知字段时一律 fail-closed 返回 null，不抛异常。
 * - 里程碑只认累计完成次数，触发条件为“当前次数恰好等于阈值且该键未见”；
 *   不因跳过阈值而补发，也不存在连续天数、断签或惩罚。
 * - 里程碑不受冷却限制；时段与空闲反应受冷却限制，且在静默专注/隐藏或
 *   suppressed=true 时完全不返回。
 * - 返回的 dedupeKey 是调用方唯一需要持久化的值；每次展示后把它加入
 *   seenReactionKeys，可保证同一里程碑永不重复、同一时段或空闲每天最多一次。
 */

/** 由 W1-02 companion 决策结果 / W2 适配器传入的陪伴模式。 */
export type AmbientMode = "silent_focus" | "idle_companion" | "rest_interactive" | "hidden";

/** 本地时间四时段：早 05:00–11:59、午 12:00–17:59、晚 18:00–22:59、深夜 23:00–04:59。 */
export type AmbientTimeOfDay = "morning" | "noon" | "evening" | "late_night";

export type AmbientTimeOfDayId =
  | "time_of_day_morning"
  | "time_of_day_noon"
  | "time_of_day_evening"
  | "time_of_day_late_night";

export type AmbientMilestoneId =
  | "milestone_focus_1"
  | "milestone_focus_10"
  | "milestone_focus_50"
  | "milestone_focus_100"
  | "milestone_break_1"
  | "milestone_break_10"
  | "milestone_break_50"
  | "milestone_break_100";

export type AmbientReactionId = AmbientTimeOfDayId | AmbientMilestoneId | "idle_return";

export type AmbientReactionKind = "time_of_day" | "milestone" | "idle_return";

export type AmbientReaction = {
  id: AmbientReactionId;
  kind: AmbientReactionKind;
  /** 数值越大优先级越高。里程碑始终高于空闲返回，空闲返回高于时段反应。 */
  priority: number;
  /** 调用方持久化并在下一次调用时传回 seenReactionKeys 的稳定键。 */
  dedupeKey: string;
  /** 英文稳定诊断码，不得作为用户可见文案。 */
  reason: string;
};

export type AmbientMilestone = {
  id: AmbientMilestoneId;
  counter: "focus" | "break";
  threshold: number;
  priority: number;
};

/**
 * 时段边界。startHour 含、endHour 不含（按本地小时 0–23 判断）；
 * 深夜窗口跨午夜，即 [23, 24) ∪ [0, 5)。
 */
export const AMBIENT_TIME_OF_DAY_BOUNDARIES = Object.freeze({
  morning: Object.freeze({ startHour: 5, endHour: 12 }),
  noon: Object.freeze({ startHour: 12, endHour: 18 }),
  evening: Object.freeze({ startHour: 18, endHour: 23 }),
  late_night: Object.freeze({ startHour: 23, endHour: 5 }),
});

/** 非里程碑反应距上次反应的最小间隔（30 分钟）。恰好 30 分钟时允许。 */
export const AMBIENT_COOLDOWN_MS = 30 * 60 * 1000;

/** 距上次完成专注达到该间隔（24 小时）时可返回一次 idle_return。 */
export const AMBIENT_IDLE_RETURN_MS = 24 * 60 * 60 * 1000;

/** 三档优先级基数；里程碑的具体优先级见 AMBIENT_MILESTONES。 */
export const AMBIENT_PRIORITY = Object.freeze({
  time_of_day: 100,
  idle_return: 200,
  milestone_base: 300,
});

/**
 * 累计里程碑表（仅累计次数，不是连续天数）。
 * 同一阈值下专注优先于休息；更高阈值优先于更低阈值。
 */
export const AMBIENT_MILESTONES: readonly AmbientMilestone[] = Object.freeze([
  { id: "milestone_focus_1", counter: "focus", threshold: 1, priority: AMBIENT_PRIORITY.milestone_base + 10 },
  { id: "milestone_focus_10", counter: "focus", threshold: 10, priority: AMBIENT_PRIORITY.milestone_base + 20 },
  { id: "milestone_focus_50", counter: "focus", threshold: 50, priority: AMBIENT_PRIORITY.milestone_base + 50 },
  { id: "milestone_focus_100", counter: "focus", threshold: 100, priority: AMBIENT_PRIORITY.milestone_base + 100 },
  { id: "milestone_break_1", counter: "break", threshold: 1, priority: AMBIENT_PRIORITY.milestone_base + 5 },
  { id: "milestone_break_10", counter: "break", threshold: 10, priority: AMBIENT_PRIORITY.milestone_base + 15 },
  { id: "milestone_break_50", counter: "break", threshold: 50, priority: AMBIENT_PRIORITY.milestone_base + 45 },
  { id: "milestone_break_100", counter: "break", threshold: 100, priority: AMBIENT_PRIORITY.milestone_base + 95 },
]);

/**
 * 一次评估的输入。除 now 与 mode 外均可省略，按注释中的安全默认值处理：
 * - 缺省 focusCount / breakCount 为 0（没有历史，不补发里程碑）；
 * - 缺省 lastFocusCompletedAt / lastReactionAt 为 null（没有历史、没有冷却）；
 * - 缺省 seenReactionKeys 为空数组，suppressed 为 false。
 * 任何字段显式给出非法值（包括负计数、非法 Date、非字符串去重键、未知字段）都返回 null。
 */
export type AmbientInput = {
  /** 注入的当前本地时间；必须是通过 Date 构造的有效时间。 */
  now: Date;
  /** W1-02 companion 的决策结果。 */
  mode: AmbientMode;
  /** 硬抑制（如全屏、隐藏、安静时段）；默认 false。 */
  suppressed?: boolean;
  /** 累计完成的专注次数（已完成并记入历史）。默认 0。 */
  focusCount?: number;
  /** 累计完成的休息次数（已完成并记入历史）。默认 0。 */
  breakCount?: number;
  /** 上次完成专注的时间（毫秒时间戳或 Date）；null/省略表示没有历史。 */
  lastFocusCompletedAt?: Date | number | null;
  /** 上次实际给出环境反应的时间；null/省略表示没有记录。 */
  lastReactionAt?: Date | number | null;
  /** 已消费的 dedupeKey 列表（不是无日期的 id）。默认空。 */
  seenReactionKeys?: readonly string[];
};

type NormalizedAmbientInput = {
  now: Date;
  mode: AmbientMode;
  suppressed: boolean;
  focusCount: number;
  breakCount: number;
  lastFocusCompletedAt: number | null;
  lastReactionAt: number | null;
  seen: Set<string>;
};

const AMBIENT_INPUT_KEYS: readonly string[] = [
  "now",
  "mode",
  "suppressed",
  "focusCount",
  "breakCount",
  "lastFocusCompletedAt",
  "lastReactionAt",
  "seenReactionKeys",
];

const TIME_OF_DAY_ORDER: readonly AmbientTimeOfDay[] = ["morning", "noon", "evening", "late_night"];

const TIME_OF_DAY_IDS: Record<AmbientTimeOfDay, AmbientTimeOfDayId> = {
  morning: "time_of_day_morning",
  noon: "time_of_day_noon",
  evening: "time_of_day_evening",
  late_night: "time_of_day_late_night",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAmbientMode(value: unknown): value is AmbientMode {
  return value === "silent_focus" || value === "idle_companion" || value === "rest_interactive" || value === "hidden";
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** undefined = 提供的值非法；null = 未提供/明确为空；数字 = 毫秒时间戳。 */
function readOptionalTimestamp(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return undefined;
}

function readSeenKeys(value: unknown): Set<string> | null {
  if (value === undefined) return new Set();
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  for (const key of value) {
    if (typeof key !== "string") return null;
    seen.add(key);
  }
  return seen;
}

function normalizeInput(raw: unknown): NormalizedAmbientInput | null {
  if (!isRecord(raw)) return null;
  for (const key of Object.keys(raw)) {
    if (!AMBIENT_INPUT_KEYS.includes(key)) return null;
  }

  const rawNow = raw.now;
  if (!(rawNow instanceof Date) || !Number.isFinite(rawNow.getTime())) return null;
  const mode = raw.mode;
  if (!isAmbientMode(mode)) return null;

  const rawSuppressed = raw.suppressed;
  if (rawSuppressed !== undefined && typeof rawSuppressed !== "boolean") return null;

  const rawFocusCount = raw.focusCount === undefined ? 0 : raw.focusCount;
  const rawBreakCount = raw.breakCount === undefined ? 0 : raw.breakCount;
  if (!isCount(rawFocusCount) || !isCount(rawBreakCount)) return null;

  const lastFocusCompletedAt = readOptionalTimestamp(raw.lastFocusCompletedAt);
  const lastReactionAt = readOptionalTimestamp(raw.lastReactionAt);
  if (lastFocusCompletedAt === undefined || lastReactionAt === undefined) return null;

  const seen = readSeenKeys(raw.seenReactionKeys);
  if (seen === null) return null;

  return {
    now: rawNow,
    mode,
    suppressed: rawSuppressed === true,
    focusCount: rawFocusCount,
    breakCount: rawBreakCount,
    lastFocusCompletedAt,
    lastReactionAt,
    seen,
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** 本地日历日期（不是 UTC 日期），用于时段/空闲反应的每日去重键。 */
function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * 按本地小时划分四时段。now 非法时返回 null（不读取系统时钟）。
 * 边界：04:59 → late_night，05:00 → morning，11:59 → morning，12:00 → noon，
 * 17:59 → noon，18:00 → evening，22:59 → evening，23:00 → late_night。
 */
export function classifyAmbientTime(now: Date): AmbientTimeOfDay | null {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  const hour = now.getHours();
  for (const period of TIME_OF_DAY_ORDER) {
    const boundary = AMBIENT_TIME_OF_DAY_BOUNDARIES[period];
    if (boundary.startHour < boundary.endHour) {
      if (hour >= boundary.startHour && hour < boundary.endHour) return period;
    } else if (hour >= boundary.startHour || hour < boundary.endHour) {
      return period;
    }
  }
  return null;
}

function selectMilestone(state: NormalizedAmbientInput): AmbientMilestone | null {
  let selected: AmbientMilestone | null = null;
  for (const milestone of AMBIENT_MILESTONES) {
    const count = milestone.counter === "focus" ? state.focusCount : state.breakCount;
    // 仅“恰好达到”该计数时触发：跳过阈值不补发，重置后从 0 重新累计也不惩罚。
    if (count !== milestone.threshold) continue;
    // 里程碑的 dedupeKey 就是它的 id（稳定、可长期持久化）。
    if (state.seen.has(milestone.id)) continue;
    if (selected === null || milestone.priority > selected.priority) selected = milestone;
  }
  return selected;
}

function milestoneReaction(milestone: AmbientMilestone): AmbientReaction {
  return {
    id: milestone.id,
    kind: "milestone",
    priority: milestone.priority,
    dedupeKey: milestone.id,
    reason: `cumulative_milestone:${milestone.counter}:${milestone.threshold}`,
  };
}

/**
 * 评估一次环境与行为反应，返回单个最高优先级候选或 null。
 *
 * 优先级：里程碑（不受冷却）> idle_return > 时段反应。
 * 抑制：mode 为 silent_focus / hidden 或 suppressed=true 时一律 null；
 *       rest_interactive 只允许里程碑；时段与空闲反应只在 idle_companion 返回。
 * 冷却：对非里程碑反应，距 lastReactionAt 不足 30 分钟返回 null（恰好 30 分钟允许）。
 * 去重：里程碑按 id 永远一次；时段与空闲按“id + 本地日期”每天最多一次。
 * 纯函数：不修改入参，frozen 输入也可调用，同一输入永远得到相同输出。
 */
export function evaluateAmbient(input: AmbientInput): AmbientReaction | null {
  const state = normalizeInput(input);
  if (state === null) return null;
  if (state.suppressed) return null;
  if (state.mode === "silent_focus" || state.mode === "hidden") return null;

  const milestone = selectMilestone(state);
  if (milestone !== null) return milestoneReaction(milestone);

  if (state.mode !== "idle_companion") return null;

  const nowMs = state.now.getTime();
  if (state.lastReactionAt !== null && nowMs - state.lastReactionAt < AMBIENT_COOLDOWN_MS) return null;

  const dateKey = localDateKey(state.now);

  if (state.lastFocusCompletedAt !== null && nowMs - state.lastFocusCompletedAt >= AMBIENT_IDLE_RETURN_MS) {
    const dedupeKey = `idle_return:${dateKey}`;
    if (!state.seen.has(dedupeKey)) {
      return {
        id: "idle_return",
        kind: "idle_return",
        priority: AMBIENT_PRIORITY.idle_return,
        dedupeKey,
        reason: "24h_since_last_focus",
      };
    }
  }

  const period = classifyAmbientTime(state.now);
  if (period === null) return null;
  const id = TIME_OF_DAY_IDS[period];
  const dedupeKey = `${id}:${dateKey}`;
  if (state.seen.has(dedupeKey)) return null;

  return {
    id,
    kind: "time_of_day",
    priority: AMBIENT_PRIORITY.time_of_day,
    dedupeKey,
    reason: `local_time:${period}`,
  };
}
