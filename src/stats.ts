export type HistoryKind = "focus" | "short_break" | "long_break" | "break";
export type HistoryEntry = { kind: HistoryKind; elapsedSeconds: number; endedAt: number };
export type DayStats = {
  date: string;
  label: string;
  shortDate: string;
  focusSeconds: number;
  breakSeconds: number;
  focusCount: number;
  breakCount: number;
};
export type StatsSummary = {
  todayFocusSeconds: number;
  todayBreakSeconds: number;
  todayFocusCount: number;
  weekFocusSeconds: number;
  weekBreakSeconds: number;
  weekFocusCount: number;
  weekBreakCount: number;
  weekShortBreakCount: number;
  weekLongBreakCount: number;
  days: DayStats[];
};

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const pad = (value: number) => String(value).padStart(2, "0");

/** Local calendar day, not UTC; the SQLite rows keep absolute timestamps. */
export function localDateKey(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayAt(date: Date, offset: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

/**
 * Group completed records into the last seven local days, oldest first.
 * Invalid rows are ignored so a bad record cannot distort the whole view.
 */
export function summarizeStats(entries: readonly HistoryEntry[], now: Date = new Date()): StatsSummary {
  const todayKey = localDateKey(dayAt(now, 0));
  const days: DayStats[] = [];
  const byKey = new Map<string, DayStats>();
  for (let offset = -6; offset <= 0; offset++) {
    const day = dayAt(now, offset);
    const date = localDateKey(day);
    const entry: DayStats = {
      date,
      label: offset === 0 ? "今天" : WEEKDAYS[day.getDay()],
      shortDate: `${day.getMonth() + 1}/${day.getDate()}`,
      focusSeconds: 0,
      breakSeconds: 0,
      focusCount: 0,
      breakCount: 0,
    };
    days.push(entry);
    byKey.set(date, entry);
  }
  const summary: StatsSummary = {
    todayFocusSeconds: 0,
    todayBreakSeconds: 0,
    todayFocusCount: 0,
    weekFocusSeconds: 0,
    weekBreakSeconds: 0,
    weekFocusCount: 0,
    weekBreakCount: 0,
    weekShortBreakCount: 0,
    weekLongBreakCount: 0,
    days,
  };
  for (const entry of entries) {
    if (!entry || typeof entry.endedAt !== "number" || !Number.isFinite(entry.endedAt)) continue;
    const seconds = Number(entry.elapsedSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    if (!["focus", "short_break", "long_break", "break"].includes(entry.kind)) continue;
    const ended = new Date(entry.endedAt * 1000);
    if (Number.isNaN(ended.getTime())) continue;
    const key = localDateKey(ended);
    const day = byKey.get(key);
    if (!day) continue;
    if (entry.kind === "focus") {
      day.focusSeconds += seconds;
      day.focusCount += 1;
      summary.weekFocusSeconds += seconds;
      summary.weekFocusCount += 1;
      if (key === todayKey) {
        summary.todayFocusSeconds += seconds;
        summary.todayFocusCount += 1;
      }
    } else {
      day.breakSeconds += seconds;
      day.breakCount += 1;
      summary.weekBreakSeconds += seconds;
      summary.weekBreakCount += 1;
      if (entry.kind === "short_break") summary.weekShortBreakCount += 1;
      else if (entry.kind === "long_break") summary.weekLongBreakCount += 1;
      if (key === todayKey) summary.todayBreakSeconds += seconds;
    }
  }
  return summary;
}

export function formatDuration(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  if (minutes < 1) return "不到 1 分钟";
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分钟`;
}
