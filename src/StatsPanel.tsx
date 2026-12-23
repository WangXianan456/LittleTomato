import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatDuration, summarizeStats, type HistoryEntry, type StatsSummary } from "./stats.ts";

export default function StatsPanel() {
  const [summary, setSummary] = useState<StatsSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      const entries = await invoke<HistoryEntry[]>("timer_history", { days: 30 });
      setSummary(summarizeStats(entries, new Date()));
      setFailed(false);
      setNotice("");
    } catch (error) {
      setFailed(true);
      setNotice(typeof error === "string" ? error : "暂时无法读取专注记录。");
    }
  }
  useEffect(() => { void load(); }, []);

  if (failed && !summary) {
    return <section aria-labelledby="stats-heading">
      <div className="section-heading"><h2 id="stats-heading">专注足迹</h2><p>看看这一周的专注与休息，不评判快慢。</p></div>
      <div className="settings-card stats-error" role="alert"><p>{notice || "暂时无法读取专注记录。"}</p><button type="button" onClick={() => void load()}>重新读取</button></div>
    </section>;
  }
  if (!summary) {
    return <section aria-labelledby="stats-heading">
      <div className="section-heading"><h2 id="stats-heading">专注足迹</h2><p>看看这一周的专注与休息，不评判快慢。</p></div>
      <div className="settings-card stats-loading">正在读取记录…</div>
    </section>;
  }

  const max = Math.max(1, ...summary.days.map(day => day.focusSeconds + day.breakSeconds));
  const empty = summary.weekFocusSeconds === 0 && summary.weekBreakSeconds === 0;

  return <section aria-labelledby="stats-heading">
    <div className="section-heading"><h2 id="stats-heading">专注足迹</h2><p>看看这一周的专注与休息，不评判快慢。</p></div>
    <div className="stats-cards">
      <div className="settings-card stats-card">
        <span>今天专注</span>
        <strong>{formatDuration(summary.todayFocusSeconds)}</strong>
        <small>{`完成 ${summary.todayFocusCount} 轮`}</small>
      </div>
      <div className="settings-card stats-card">
        <span>本周专注</span>
        <strong>{formatDuration(summary.weekFocusSeconds)}</strong>
        <small>{`完成 ${summary.weekFocusCount} 轮`}</small>
      </div>
      <div className="settings-card stats-card">
        <span>本周休息</span>
        <strong>{formatDuration(summary.weekBreakSeconds)}</strong>
        <small>{`短休息 ${summary.weekShortBreakCount} 次 · 长休息 ${summary.weekLongBreakCount} 次`}</small>
      </div>
    </div>
    <div className="settings-card stats-chart-card">
      <div className="stats-chart-heading"><strong>最近 7 天</strong><span><i className="stats-legend-focus" aria-hidden="true" />专注 <i className="stats-legend-break" aria-hidden="true" />休息</span></div>
      {empty && <p className="stats-empty">这一周还没有完成的记录。开始一轮专注，之后这里会出现你的足迹。</p>}
      <div className="stats-chart" role="group" aria-label="最近 7 天的专注与休息时长">
        {summary.days.map(day => {
          const total = day.focusSeconds + day.breakSeconds;
          return <div className="stats-day" key={day.date} aria-label={`${day.shortDate} ${day.label}：专注 ${formatDuration(day.focusSeconds)}，休息 ${formatDuration(day.breakSeconds)}`}>
            <div className="stats-stack" role="presentation">
              <span className="stats-bar stats-bar-break" style={{ height: `${(day.breakSeconds / max) * 100}%` }} />
              <span className="stats-bar stats-bar-focus" style={{ height: `${(day.focusSeconds / max) * 100}%` }} />
            </div>
            <span className="stats-day-label">{day.label}</span>
            <span className="stats-day-date">{day.shortDate}</span>
            <span className="stats-day-value">{total > 0 ? formatDuration(day.focusSeconds) : "—"}</span>
          </div>;
        })}
      </div>
    </div>
    <div className="setting-note"><span aria-hidden="true">↳</span><p>只统计已经完成的专注和休息时段。<br />这些数字用来看看自己的节奏，不代表好坏。</p></div>
  </section>;
}
