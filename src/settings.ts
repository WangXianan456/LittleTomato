import type { CharacterId } from "./characters.ts";
export type ReminderStyle = "gentle" | "standard" | "strict";
export type Settings = {
  character: CharacterId;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  roundsBeforeLongBreak: number;
  petSize: number;
  alwaysOnTop: boolean;
  reducedMotion: boolean;
  theme: "system" | "light" | "dark";
  launchOnStartup: boolean;
  reminderStyle: ReminderStyle;
  reminderSound: boolean;
  idleNap: boolean;
  quietHours: boolean;
  quietStartMinutes: number;
  quietEndMinutes: number;
};
export const defaultSettings: Settings = {
  character: "tomato",
  focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15,
  roundsBeforeLongBreak: 4, petSize: 160, alwaysOnTop: true,
  reducedMotion: false, theme: "system", launchOnStartup: false,
  reminderStyle: "standard", reminderSound: false, idleNap: true,
  quietHours: false, quietStartMinutes: 22 * 60, quietEndMinutes: 7 * 60,
};
export const numberFields = {
  focusMinutes: { label: "专注时长", min: 1, max: 180, unit: "分钟" },
  shortBreakMinutes: { label: "短休息", min: 1, max: 60, unit: "分钟" },
  longBreakMinutes: { label: "长休息", min: 1, max: 120, unit: "分钟" },
  roundsBeforeLongBreak: { label: "长休息间隔", min: 2, max: 12, unit: "轮专注" },
  petSize: { label: "桌宠大小", min: 80, max: 240, unit: "像素" },
} as const;
export type NumberKey = keyof typeof numberFields;
export const timeFields = {
  quietStartMinutes: { label: "安静开始" },
  quietEndMinutes: { label: "安静结束" },
} as const;
export type TimeKey = keyof typeof timeFields;
export type SettingsDraft = Omit<Settings, NumberKey | TimeKey> & Record<NumberKey, number | ""> & Record<TimeKey, number | "">;
export function validateSettings(draft: SettingsDraft): string | null {
  for (const key of Object.keys(numberFields) as NumberKey[]) {
    const value = draft[key]; const { label, min, max } = numberFields[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return `${label}请填写 ${min}–${max} 之间的整数。`;
  }
  for (const key of Object.keys(timeFields) as TimeKey[]) {
    const value = draft[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1439) return `${timeFields[key].label}时间请填写有效的时刻。`;
  }
  if (draft.quietHours && draft.quietStartMinutes === draft.quietEndMinutes) return "安静时段的开始和结束时间不能相同。";
  return null;
}
export function minutesToTime(value: number | "") {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const minutes = Math.max(0, Math.min(1439, Math.round(value)));
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
export function timeToMinutes(value: string): number | "" {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return "";
  return hours * 60 + minutes;
}
