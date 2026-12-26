/**
 * W2-02 三态陪伴适配层：把应用状态汇总成 `decideCompanion` 的合法输入，再把决策
 * 翻译成界面层的四个开关。
 *
 * 纯函数：不读系统时钟、不读 DOM / 存储、不修改入参。唯一的时间来源是注入的
 * `minuteOfDay`；当它为 null（未知）时，允许从同样注入的 `nowMs` 推导本地分钟数，
 * 仍然不读取系统时钟。
 *
 * CompanionSources → companion.ts 的 CompanionInput 映射：
 * - `timer`：直接传 status / phase；缺失或非法时传 `timer: null`。companion.ts 的
 *   timer 没有默认值，会按 fail-closed 返回 `invalid_input`。
 * - `quietHours`：`enabled` 为 false、缺失或 null 时传 `quietHours: false`，并且
 *   完全不传时段值，避免未启用时残留的非法时段触发 fail-closed。
 * - `minuteOfDay`：0–1439 的整数；为 null 时用注入的 `nowMs` 推导本地分钟数；
 *   两者都不可用时不传 nowMinutes（安静时段跨午夜时会由 decideCompanion 判定为
 *   `invalid_quiet_hours`）。
 * - `presence.hidden`：映射到 companion 的 `autoHidden`（现有 `Presence.autoHidden`
 *   是 App 唯一的隐藏信号）；字段缺失按 false（与 companion 缺省一致）。
 * - `reminderPending`：直接传；缺失按 false。
 *
 * 未接线（W1 预留、本 source 形状未包含）：`userHidden`、`screenLocked`、
 * `restRitualActive`、`reducedMotion`、`reminderSoundEnabled`。App 目前没有这些源；
 * 需要时由 lead 扩展 CompanionSources，或继续由 App 层单独处理（如动画降低）。
 *
 * 决策 → 开关（CompanionEffects）：
 * - `speech` ← `allowProactiveSpeech`：没有待处理提醒时的主动开口。静默专注、
 *   打盹、硬闸门或失败关闭时为 false；提醒文案与直接回应不受它控制。
 * - `reminder` ← `reminderDelivery === "deliver"`：静默专注仍可送达；硬闸门、
 *   安静时段、打盹（无待处理提醒）与非法输入时延后。
 * - `reaction` ← `allowBubble`：自主气泡 / 反应。刻意不折叠 `allowInteraction`：
 *   companion.ts 要求静默专注与打盹时仍接受用户点击 / 拖拽并直接回应，这部分由
 *   App 现有交互路径自行处理，不归本开关管。也不折叠 `allowMotion`：动画层另有
 *   `settings.reducedMotion`。
 * - `ambient` ← 允许尝试环境反应：非静默专注、`allowBubble` 为真、没有可送达的
 *   待处理提醒（提醒优先占用气泡）、且不处于打盹中。为 true 时调用方仍应把
 *   `mode` 与 `suppressed: !ambient` 传给环境反应评估。
 * - `reason` ← `decision.reason`：英文稳定诊断码（`invalid_input` /
 *   `invalid_quiet_hours` / 硬闸门名 / 三态名），不是用户可见文案。
 *
 * 非法输入：遵循 companion.ts 的约定——`undefined` 视为缺省，显式提供的非法值
 * 一律 fail-closed（四个开关全部 false，reason 为 `invalid_input` 或
 * `invalid_quiet_hours`），不抛异常。额外字段会被忽略（适配层只挑选已知字段），
 * 不会把无关状态传给严格校验。
 */

import {
  decideCompanion,
  type CompanionDecision,
  type CompanionInput,
  type CompanionMode,
  type CompanionTimerPhase,
  type CompanionTimerStatus,
} from "./companion.ts";

export type CompanionSources = {
  timer: {
    status: CompanionTimerStatus;
    phase: CompanionTimerPhase;
  } | null;
  quietHours: {
    enabled: boolean;
    startMinute: number;
    endMinute: number;
  } | null;
  /** 0..1439 的本地分钟数；null 表示未知（可用 `nowMs` 推导）。 */
  minuteOfDay: number | null;
  presence: {
    sleeping: boolean;
    hidden: boolean;
    fullscreen: boolean;
  } | null;
  reminderPending: boolean;
  /** 注入的当前毫秒时间戳；仅用于推导缺失的 minuteOfDay。 */
  nowMs: number;
};

export type CompanionEffects = {
  /** 是否允许主动说话（提醒文案与直接回应不受此开关控制）。 */
  speech: boolean;
  /** 是否允许立即投递待处理提醒。 */
  reminder: boolean;
  /** 是否允许自主气泡 / 反应。 */
  reaction: boolean;
  /** 是否允许尝试环境反应（仍需按 mode/suppressed 调用环境规则）。 */
  ambient: boolean;
  /** 决策的英文稳定码，仅用于诊断，不是用户可见文案。 */
  reason: string;
};

/** 在 CompanionEffects 之外额外提供三态模式，供环境反应适配层使用。 */
export type CompanionAssessment = {
  effects: CompanionEffects;
  mode: CompanionMode;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimerStatus(value: unknown): value is CompanionTimerStatus {
  return value === "ready" || value === "running" || value === "paused" || value === "completed";
}

function isTimerPhase(value: unknown): value is CompanionTimerPhase {
  return value === "focus" || value === "short_break" || value === "long_break";
}

function isMinute(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1439;
}

/** 从注入的时间戳推导本地分钟数（只读 `nowMs`，不读系统时钟）。 */
function minuteOfDayFromNowMs(nowMs: unknown): number | undefined {
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) return undefined;
  const date = new Date(nowMs);
  if (!Number.isFinite(date.getTime())) return undefined;
  const minute = date.getHours() * 60 + date.getMinutes();
  return isMinute(minute) ? minute : undefined;
}

function effectsFrom(decision: CompanionDecision, sleeping: boolean): CompanionEffects {
  const reminder = decision.reminderDelivery === "deliver";
  const ambient =
    decision.mode !== "silent_focus" &&
    decision.allowBubble &&
    !reminder &&
    !sleeping;
  return {
    speech: decision.allowProactiveSpeech,
    reminder,
    reaction: decision.allowBubble,
    ambient,
    reason: decision.reason,
  };
}

/** 无法构造合法输入时的最保守结果：沿用 companion.ts 的 fail-closed 决策。 */
function closedAssessment(): CompanionAssessment {
  const decision = decideCompanion({ timer: null });
  return { effects: effectsFrom(decision, false), mode: decision.mode };
}

/**
 * 评估陪伴状态，返回四个开关与三态模式。永远不抛异常：非法输入退化为
 * `invalid_input` / `invalid_quiet_hours` 的全 false 结果。
 *
 * 环境反应建议接线：
 * `ambientCandidate({ mode: assessment.mode, suppressed: !assessment.effects.ambient, ... })`。
 */
export function assessCompanion(sources: CompanionSources): CompanionAssessment {
  const source: unknown = sources;
  if (!isRecord(source)) return closedAssessment();

  let valid = true;
  const invalidate = () => {
    valid = false;
  };
  const readFlag = (value: unknown): boolean => {
    if (value === undefined || value === null) return false;
    if (typeof value === "boolean") return value;
    invalidate();
    return false;
  };

  // timer：没有默认值，缺失或非法都交给 decideCompanion 判为 invalid_input。
  let timer: CompanionInput["timer"] = null;
  const rawTimer = source.timer;
  if (isRecord(rawTimer) && isTimerStatus(rawTimer.status) && isTimerPhase(rawTimer.phase)) {
    timer = { status: rawTimer.status, phase: rawTimer.phase };
  } else {
    invalidate();
  }

  // presence：null/缺失表示“没有检测到阻断信号”，字段缺失按 false。
  let presence: CompanionInput["presence"] = null;
  const rawPresence = source.presence;
  let presenceProvided = false;
  if (rawPresence !== undefined && rawPresence !== null) {
    presenceProvided = true;
    if (!isRecord(rawPresence)) {
      invalidate();
    } else {
      presence = {
        sleeping: readFlag(rawPresence.sleeping),
        fullscreen: readFlag(rawPresence.fullscreen),
        autoHidden: readFlag(rawPresence.hidden),
      };
    }
  }

  // quietHours：未启用时完全不传时段值。
  let quietHours = false;
  let quietStart: number | undefined;
  let quietEnd: number | undefined;
  const rawQuiet = source.quietHours;
  if (rawQuiet !== undefined && rawQuiet !== null) {
    if (!isRecord(rawQuiet)) {
      invalidate();
    } else {
      quietHours = readFlag(rawQuiet.enabled);
      if (quietHours) {
        quietStart = isMinute(rawQuiet.startMinute) ? rawQuiet.startMinute : undefined;
        quietEnd = isMinute(rawQuiet.endMinute) ? rawQuiet.endMinute : undefined;
      }
    }
  }

  const reminderPending = readFlag(source.reminderPending);

  // minuteOfDay：显式非法值 fail-closed；null 视为未知，尝试从注入的 nowMs 推导。
  let minuteOfDay: number | undefined;
  const rawMinute = source.minuteOfDay;
  if (rawMinute === undefined || rawMinute === null) {
    minuteOfDay = minuteOfDayFromNowMs(source.nowMs);
  } else if (isMinute(rawMinute)) {
    minuteOfDay = rawMinute;
  } else {
    invalidate();
  }

  if (!valid) return closedAssessment();

  const input: CompanionInput = {
    timer,
    presence: presenceProvided ? presence : null,
    quietHours,
    reminderPending,
  };
  // 只有两个边界都合法时才传时段，避免 NaN/undefined 进入严格校验。
  if (quietHours && quietStart !== undefined && quietEnd !== undefined) {
    input.quietStartMinutes = quietStart;
    input.quietEndMinutes = quietEnd;
  }
  if (quietHours && minuteOfDay !== undefined) {
    input.nowMinutes = minuteOfDay;
  }

  const decision = decideCompanion(input);
  const sleeping = presenceProvided && presence !== null && presence.sleeping === true;
  return { effects: effectsFrom(decision, sleeping), mode: decision.mode };
}

/** 只返回四个界面开关；语义见文件头注释。 */
export function companionEffects(sources: CompanionSources): CompanionEffects {
  return assessCompanion(sources).effects;
}
