/**
 * W1-02 三态陪伴策略：静默专注 / 待机陪伴 / 休息互动。
 *
 * 这是三态与“打扰权限”的唯一决策源。函数是纯函数：只读调用方传入的
 * `CompanionInput`，不读系统时钟/定时器/DOM/存储，不修改入参，也不改变计时器、
 * 提醒或桌宠状态。W1 只返回决策，W2 负责适配现有数据并消费结果。
 *
 * 优先级（高 → 低）：
 * 1. `invalid_input` / `invalid_quiet_hours`：非法、未知或缺少必填 timer 的输入
 *    一律 fail-closed：所有 allow* 为 false，`reminderDelivery` 为 `defer`。
 * 2. `fullscreen`（硬闸门）
 * 3. `screen_locked`（锁屏/会话不可见，硬闸门；可选输入）
 * 4. `auto_hidden`（硬闸门）
 * 5. `user_hidden`（硬闸门）
 * 6. `quiet_hours`（安静时段生效，硬闸门）
 * 7. `sleeping`（仅在没有待处理提醒时抑制）
 * 8. `pending_reminder`（不改变 mode；可唤醒打盹并放行投递）
 * 9. 基础三态：running + focus → `silent_focus`；running + 短/长休息，或
 *    `restRitualActive` → `rest_interactive`；其余 → `idle_companion`。
 *
 * 硬闸门 2–6 一律输出：allowBubble=false、allowProactiveSpeech=false、
 * allowSound=false、allowMotion=false、allowInteraction=false、
 * reminderDelivery="defer"。
 *
 * 权限语义：
 * - `allowBubble`：主动气泡。用户点击/拖拽后的直接回应、以及“待处理提醒的投递”
 *   都不由它控制（后者看 `reminderDelivery`）。
 * - `allowProactiveSpeech`：没有待处理提醒时主动开口；提醒文案和直接回应不归它管。
 * - `allowSound`：仅当提醒可投递且 `reminderSoundEnabled === true` 时为 true；
 *   任何模式都不会单独放行声音。
 * - `allowMotion`：自主动作与物理。`reducedMotion=true` 时任何模式都为 false；
 *   用户点击/拖拽触发的直接回应不受它限制（看 `allowInteraction`）。
 * - `allowInteraction`：允许接受用户主动的点击/拖拽并直接回应。`silent_focus`
 *   下仍为 true，且不得因为 `allowBubble`/`allowMotion` 为 false 而阻止直接回应；
 *   打盹时也为 true，便于手动唤醒。硬闸门与 fail-closed 时为 false。
 * - `reminderDelivery`：仅当有待处理提醒且没有被硬闸门阻挡时为 `deliver`，
 *   其余为 `defer`。`pending_reminder` 不改变 `mode`；打盹中只有存在待处理提醒
 *   时才不抑制（视为被提醒唤醒）。
 *
 * 缺省与校验：
 * - `timer` 必填：`status` 与 `phase` 都必须是已知值；缺失、null 或未知值 → fail-closed
 *   为 `idle_companion`（所有权限 false）。
 * - `presence` 可省略或为 null，缺省 `{ fullscreen:false, autoHidden:false,
 *   sleeping:false, screenLocked:false }`；`userHidden`、`restRitualActive`、
 *   `reducedMotion`、`reminderPending`、`reminderSoundEnabled` 缺省 false；
 *   `quietHours` 缺省 false（与现有 defaultSettings 一致）。
 * - `quietHours === true` 时 `quietStartMinutes` / `quietEndMinutes` 必须提供，且为
 *   0–1439 的整数；开始等于结束视作未开启（与现有 settings 校验一致），其他情形还
 *   需要整数 `nowMinutes`。区间为左闭右开，并支持跨午夜：22:00–07:00 的 23:30、
 *   06:59 安静，07:00 不安静。`nowMinutes`/时段值任何非法（NaN、Infinity、越界、
 *   非整数、类型错误）或缺省都会 fail-closed（不气泡、不出声、延后提醒）且不抛异常。
 * - 任何已提供字段类型不符、未知枚举、未知字段也会 fail-closed、不抛异常。只有
 *   `undefined` 被视为缺省；`presence: null` 等价于缺省。
 * - 缺省的 presence 表示“没有检测到阻断信号”，不是断言桌面一定可见；W2 应传入
 *   真实状态。`restRitualActive`、`userHidden`、`reminderSoundEnabled`、
 *   `screenLocked` 是 W1 预留输入，当前 App 可能尚未全部提供，单测注入，不算已接线。
 */

export type CompanionMode = "silent_focus" | "idle_companion" | "rest_interactive";

export type CompanionTimerStatus = "ready" | "running" | "paused" | "completed";

export type CompanionTimerPhase = "focus" | "short_break" | "long_break";

export type CompanionReason =
  | "invalid_input"
  | "invalid_quiet_hours"
  | "fullscreen"
  | "screen_locked"
  | "auto_hidden"
  | "user_hidden"
  | "quiet_hours"
  | "sleeping"
  | "pending_reminder"
  | "silent_focus"
  | "rest_break"
  | "rest_ritual"
  | "idle_companion";

export type CompanionReminderDelivery = "deliver" | "defer";

/**
 * W1/W2 适配器传入的最小状态。所有字段都由调用方显式汇总；本模块不读取任何外部状态。
 * 字段缺省与非法值的处理见文件头注释。
 */
export type CompanionInput = {
  timer: {
    status: CompanionTimerStatus;
    phase: CompanionTimerPhase;
  } | null;
  presence?: {
    fullscreen?: boolean;
    autoHidden?: boolean;
    sleeping?: boolean;
    /** W1 预留：锁屏或会话不可见。缺省 false。 */
    screenLocked?: boolean;
  } | null;
  /** W1 预留：用户手动隐藏桌宠。缺省 false。 */
  userHidden?: boolean;
  /** W1 预留：休息仪式进行中。缺省 false。 */
  restRitualActive?: boolean;
  reducedMotion?: boolean;
  quietHours?: boolean;
  quietStartMinutes?: number;
  quietEndMinutes?: number;
  nowMinutes?: number;
  /** 是否存在待处理提醒。 */
  reminderPending?: boolean;
  /** 对应 Settings.reminderSound；缺省 false。 */
  reminderSoundEnabled?: boolean;
};

export type CompanionDecision = {
  mode: CompanionMode;
  allowBubble: boolean;
  allowProactiveSpeech: boolean;
  allowSound: boolean;
  allowMotion: boolean;
  allowInteraction: boolean;
  reminderDelivery: CompanionReminderDelivery;
  /** 英文稳定码，仅用于开发者诊断，不是用户可见文案。 */
  reason: CompanionReason;
};

type NormalizedPresence = {
  fullscreen: boolean;
  screenLocked: boolean;
  autoHidden: boolean;
  sleeping: boolean;
};

type NormalizedInput = {
  timerStatus: CompanionTimerStatus;
  timerPhase: CompanionTimerPhase;
  presence: NormalizedPresence;
  userHidden: boolean;
  restRitualActive: boolean;
  reducedMotion: boolean;
  quietHours: boolean;
  /** `null` 表示提供了非法值。 */
  quietStartMinutes: number | undefined | null;
  quietEndMinutes: number | undefined | null;
  nowMinutes: number | undefined | null;
  reminderPending: boolean;
  reminderSoundEnabled: boolean;
};

const TOP_LEVEL_KEYS: readonly string[] = [
  "timer",
  "presence",
  "userHidden",
  "restRitualActive",
  "reducedMotion",
  "quietHours",
  "quietStartMinutes",
  "quietEndMinutes",
  "nowMinutes",
  "reminderPending",
  "reminderSoundEnabled",
];

const TIMER_KEYS: readonly string[] = ["status", "phase"];

const PRESENCE_KEYS: readonly string[] = ["fullscreen", "autoHidden", "sleeping", "screenLocked"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(record).every((key) => allowed.includes(key));
}

function isTimerStatus(value: unknown): value is CompanionTimerStatus {
  return value === "ready" || value === "running" || value === "paused" || value === "completed";
}

function isTimerPhase(value: unknown): value is CompanionTimerPhase {
  return value === "focus" || value === "short_break" || value === "long_break";
}

function readBoolean(value: unknown, fallback: boolean): boolean | null {
  if (value === undefined) return fallback;
  return typeof value === "boolean" ? value : null;
}

function isMinute(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1439;
}

/** `undefined` = 缺省，`null` = 提供了非法值。 */
function readMinute(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  return isMinute(value) ? value : null;
}

function normalize(rawInput: unknown): NormalizedInput | null {
  if (!isRecord(rawInput) || !hasOnlyKeys(rawInput, TOP_LEVEL_KEYS)) return null;

  const timer = rawInput.timer;
  if (!isRecord(timer) || !hasOnlyKeys(timer, TIMER_KEYS)) return null;
  const timerStatus = timer.status;
  const timerPhase = timer.phase;
  if (!isTimerStatus(timerStatus) || !isTimerPhase(timerPhase)) return null;

  let presence: NormalizedPresence = {
    fullscreen: false,
    screenLocked: false,
    autoHidden: false,
    sleeping: false,
  };
  const rawPresence = rawInput.presence;
  if (rawPresence !== undefined && rawPresence !== null) {
    if (!isRecord(rawPresence) || !hasOnlyKeys(rawPresence, PRESENCE_KEYS)) return null;
    const fullscreen = readBoolean(rawPresence.fullscreen, false);
    const screenLocked = readBoolean(rawPresence.screenLocked, false);
    const autoHidden = readBoolean(rawPresence.autoHidden, false);
    const sleeping = readBoolean(rawPresence.sleeping, false);
    if (fullscreen === null || screenLocked === null || autoHidden === null || sleeping === null) {
      return null;
    }
    presence = { fullscreen, screenLocked, autoHidden, sleeping };
  }

  const userHidden = readBoolean(rawInput.userHidden, false);
  const restRitualActive = readBoolean(rawInput.restRitualActive, false);
  const reducedMotion = readBoolean(rawInput.reducedMotion, false);
  const quietHours = readBoolean(rawInput.quietHours, false);
  const reminderPending = readBoolean(rawInput.reminderPending, false);
  const reminderSoundEnabled = readBoolean(rawInput.reminderSoundEnabled, false);
  if (
    userHidden === null ||
    restRitualActive === null ||
    reducedMotion === null ||
    quietHours === null ||
    reminderPending === null ||
    reminderSoundEnabled === null
  ) {
    return null;
  }

  return {
    timerStatus,
    timerPhase,
    presence,
    userHidden,
    restRitualActive,
    reducedMotion,
    quietHours,
    quietStartMinutes: readMinute(rawInput.quietStartMinutes),
    quietEndMinutes: readMinute(rawInput.quietEndMinutes),
    nowMinutes: readMinute(rawInput.nowMinutes),
    reminderPending,
    reminderSoundEnabled,
  };
}

function resolveMode(input: NormalizedInput): CompanionMode {
  // 静默专注优先于残留的仪式标志：计时器正在专注时不得被休息仪式解锁。
  if (input.timerStatus === "running" && input.timerPhase === "focus") return "silent_focus";
  if (input.timerStatus === "running") return "rest_interactive";
  return input.restRitualActive ? "rest_interactive" : "idle_companion";
}

function isQuietWindow(nowMinutes: number, startMinutes: number, endMinutes: number): boolean {
  if (startMinutes === endMinutes) return false;
  if (startMinutes < endMinutes) {
    return nowMinutes >= startMinutes && nowMinutes < endMinutes;
  }
  return nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

function closedDecision(mode: CompanionMode, reason: CompanionReason): CompanionDecision {
  return {
    mode,
    allowBubble: false,
    allowProactiveSpeech: false,
    allowSound: false,
    allowMotion: false,
    allowInteraction: false,
    reminderDelivery: "defer",
    reason,
  };
}

/**
 * 汇总计时器、桌宠存在感、安静时段、待处理提醒与减少动画，给出唯一的三态模式和
 * 打扰权限。纯函数：同一输入永远得到相同结果，不修改入参、不产生副作用、不抛异常。
 */
export function decideCompanion(input: CompanionInput): CompanionDecision {
  const state = normalize(input as unknown);
  if (state === null) return closedDecision("idle_companion", "invalid_input");

  const mode = resolveMode(state);

  const quietStart = state.quietStartMinutes;
  const quietEnd = state.quietEndMinutes;
  const now = state.nowMinutes;
  if (quietStart === null || quietEnd === null || now === null) {
    return closedDecision(mode, "invalid_quiet_hours");
  }

  let quietActive = false;
  if (state.quietHours) {
    if (quietStart === undefined || quietEnd === undefined) {
      return closedDecision(mode, "invalid_quiet_hours");
    }
    if (quietStart !== quietEnd) {
      if (now === undefined) return closedDecision(mode, "invalid_quiet_hours");
      quietActive = isQuietWindow(now, quietStart, quietEnd);
    }
  }

  if (state.presence.fullscreen) return closedDecision(mode, "fullscreen");
  if (state.presence.screenLocked) return closedDecision(mode, "screen_locked");
  if (state.presence.autoHidden) return closedDecision(mode, "auto_hidden");
  if (state.userHidden) return closedDecision(mode, "user_hidden");
  if (quietActive) return closedDecision(mode, "quiet_hours");

  if (state.presence.sleeping && !state.reminderPending) {
    return {
      mode,
      allowBubble: false,
      allowProactiveSpeech: false,
      allowSound: false,
      allowMotion: false,
      allowInteraction: true,
      reminderDelivery: "defer",
      reason: "sleeping",
    };
  }

  let allowBubble: boolean;
  let allowProactiveSpeech: boolean;
  let allowMotion: boolean;
  if (mode === "silent_focus") {
    allowBubble = false;
    allowProactiveSpeech = false;
    allowMotion = false;
  } else {
    allowBubble = true;
    allowProactiveSpeech = true;
    allowMotion = !state.reducedMotion;
  }

  let reason: CompanionReason;
  if (state.reminderPending) {
    reason = "pending_reminder";
  } else if (mode === "silent_focus") {
    reason = "silent_focus";
  } else if (mode === "rest_interactive") {
    reason = state.restRitualActive ? "rest_ritual" : "rest_break";
  } else {
    reason = "idle_companion";
  }

  const reminderDelivery: CompanionReminderDelivery = state.reminderPending ? "deliver" : "defer";
  const allowSound = reminderDelivery === "deliver" && state.reminderSoundEnabled;

  return {
    mode,
    allowBubble,
    allowProactiveSpeech,
    allowSound,
    allowMotion,
    allowInteraction: true,
    reminderDelivery,
    reason,
  };
}
