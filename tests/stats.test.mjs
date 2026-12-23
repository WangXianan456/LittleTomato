import test from "node:test";
import assert from "node:assert/strict";
import { formatDuration, localDateKey, summarizeStats } from "../src/stats.ts";

const at = (year, month, day, hour, minute = 0) => new Date(year, month - 1, day, hour, minute, 0).getTime() / 1000;
const entry = (kind, elapsedSeconds, endedAt) => ({ kind, elapsedSeconds, endedAt });

test("the last seven local days are grouped and older records are ignored", () => {
  const now = new Date(2026, 11, 21, 12, 0, 0);
  const summary = summarizeStats([
    entry("focus", 1500, at(2026, 12, 21, 9)),
    entry("short_break", 300, at(2026, 12, 21, 10)),
    entry("focus", 600, at(2026, 12, 20, 23, 59)),
    entry("focus", 900, at(2026, 12, 15, 10)),
    entry("focus", 1200, at(2026, 12, 14, 10)),
    entry("break", 300, at(2026, 12, 18, 12)),
  ], now);
  assert.equal(summary.days.length, 7);
  assert.equal(summary.days[6].label, "今天");
  assert.equal(summary.days[6].date, "2026-12-21");
  assert.equal(summary.days[6].shortDate, "12/21");
  assert.equal(summary.days[0].date, "2026-12-15");
  assert.equal(summary.todayFocusSeconds, 1500);
  assert.equal(summary.todayFocusCount, 1);
  assert.equal(summary.todayBreakSeconds, 300);
  assert.equal(summary.weekFocusSeconds, 1500 + 600 + 900);
  assert.equal(summary.weekFocusCount, 3);
  assert.equal(summary.weekBreakSeconds, 300 + 300);
  assert.equal(summary.weekBreakCount, 2);
  assert.equal(summary.weekShortBreakCount, 1);
  assert.equal(summary.weekLongBreakCount, 0);
  assert.deepEqual(summary.days.map(day => day.focusSeconds), [900, 0, 0, 0, 0, 600, 1500]);
  assert.deepEqual(summary.days.map(day => day.breakSeconds), [0, 0, 0, 300, 0, 0, 300]);
});

test("entries at midnight belong to the local day that just started", () => {
  const now = new Date(2026, 11, 21, 0, 5, 0);
  const summary = summarizeStats([
    entry("focus", 60, at(2026, 12, 21, 0, 0)),
    entry("focus", 60, at(2026, 12, 20, 23, 59)),
  ], now);
  assert.equal(summary.todayFocusSeconds, 60);
  assert.equal(summary.weekFocusSeconds, 120);
  assert.equal(summary.days[5].focusSeconds, 60);
  assert.equal(summary.days[6].focusSeconds, 60);
});

test("invalid records never distort the totals", () => {
  const now = new Date(2026, 11, 21, 12, 0, 0);
  const summary = summarizeStats([
    entry("focus", 1500, at(2026, 12, 21, 9)),
    entry("focus", -10, at(2026, 12, 21, 9)),
    entry("focus", 0, at(2026, 12, 21, 9)),
    entry("focus", NaN, at(2026, 12, 21, 9)),
    { kind: "nap", elapsedSeconds: 100, endedAt: at(2026, 12, 21, 9) },
    { kind: "focus", elapsedSeconds: 100, endedAt: NaN },
    null,
  ], now);
  assert.equal(summary.todayFocusSeconds, 1500);
  assert.equal(summary.weekFocusCount, 1);
});

test("an empty week reads as zero without throwing", () => {
  const summary = summarizeStats([], new Date(2026, 11, 21, 12, 0, 0));
  assert.equal(summary.todayFocusSeconds, 0);
  assert.equal(summary.weekFocusSeconds, 0);
  assert.equal(summary.days.length, 7);
  assert.ok(summary.days.every(day => day.focusSeconds === 0 && day.breakSeconds === 0));
});

test("durations are rounded down into human units", () => {
  assert.equal(formatDuration(0), "不到 1 分钟");
  assert.equal(formatDuration(59), "不到 1 分钟");
  assert.equal(formatDuration(60), "1 分钟");
  assert.equal(formatDuration(3599), "59 分钟");
  assert.equal(formatDuration(3600), "1 小时");
  assert.equal(formatDuration(3660), "1 小时 1 分钟");
  assert.equal(formatDuration(Number.NaN), "不到 1 分钟");
  assert.equal(formatDuration(-5), "不到 1 分钟");
});

test("local date keys use the local calendar", () => {
  assert.equal(localDateKey(new Date(2026, 11, 21, 23, 59, 0)), "2026-12-21");
  assert.equal(localDateKey(new Date(2026, 0, 1, 0, 0, 0)), "2026-01-01");
});
