import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { formatTime, primaryAction, phaseLabel, recoveryMessage, type Snapshot } from "./timer";
import "./App.css";
import PetFeatures from "./PetFeatures";
import { getCharacter, artIds, cartoonIds } from "./characters";
import { defaultSettings, type Settings } from "./settings";
import { useColorTheme } from "./appearance";
import ConfirmDialog from "./ConfirmDialog";
import { interactionMessage, petMood, progressPercent, type Interaction } from "./interactions";
import "./interactions.css";
import { usePetPhysics } from "./usePetPhysics";
import "./petPhysics.css";
import { reminderActions, reminderMessage, snoozeOptions, snoozeSummary, type ReminderActionId, type ReminderSnapshot } from "./reminder";
import { characterLines, speechLines } from "./lines.ts";
import { playReminderChime } from "./sound.ts";
import type { Presence } from "./presence.ts";
import "./reminder.css";

function App() {
  const [timer, setTimer] = useState<Snapshot | null>(null);
  const [count, setCount] = useState(0);
  const [message, setMessage] = useState(characterLines.tomato.greeting);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quit, setQuit] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const lastDrag = useRef(0);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [interactionOpen, setInteractionOpen] = useState(false);
  const [reaction, setReaction] = useState<Interaction | null>(null);
  const reactionTimer = useRef<number | undefined>(undefined);
  const reactionCooldown = useRef(0);
  const interactionEntry = useRef<HTMLButtonElement>(null);
  const interactionPanel = useRef<HTMLElement>(null);
  const [settings, setSettings] = useState(defaultSettings);
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);
  const [reminder, setReminder] = useState<ReminderSnapshot | null>(null);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const reminderKey = reminder ? `${reminder.eventId}:${reminder.status}` : "";
  const theme = useColorTheme(settings.theme);
  const physics = usePetPhysics(settings.reducedMotion, settings.petSize);
  const character = getCharacter(settings.character);
  useEffect(() => { setMessage(characterLines[character.id]?.greeting ?? characterLines.tomato.greeting); setReaction(null); }, [character]);
  useEffect(() => () => window.clearTimeout(reactionTimer.current), []);
  // A new or resolved reminder closes the panels sitting behind it.
  useEffect(() => { setSnoozeOpen(false); if (reminder?.status === "pending") setInteractionOpen(false); }, [reminderKey]);
  useEffect(() => {
    if (interactionOpen) interactionPanel.current?.querySelector<HTMLButtonElement>(".interaction-options button")?.focus();
  }, [interactionOpen]);
  const acting = useRef(false);
  const revision = useRef(0);
  const root = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  useEffect(() => {
    let disposed=false;
    const listener=listen<Settings>("settings-changed", event => setSettings(event.payload));
    void listener.then(() => invoke<Settings>("get_settings")).then(value => { if (!disposed) setSettings(value); }).catch(() => setError(true));
    return () => { disposed=true; void listener.then(unlisten => unlisten()); };
  }, []);

  useEffect(() => {
    let disposed = false;
    let polling = false;
    const refresh = async () => {
      if (polling || acting.current) return;
      polling = true;
      const startedAtRevision = revision.current;
      try {
        const [snapshot, runtime, pending, currentPresence] = await Promise.all([
          invoke<Snapshot>("timer_snapshot"),
          invoke<{ completedSessions: number }>("runtime_status"),
          // The reminder service is additive: if it is unavailable the timer keeps working.
          invoke<ReminderSnapshot | null>("reminder_snapshot").catch(() => null),
          invoke<Presence | null>("presence_status").catch(() => null),
        ]);
        if (!disposed && !acting.current && startedAtRevision === revision.current) { setTimer(snapshot); setCount(runtime.completedSessions); setReminder(pending); setPresence(currentPresence); setError(false); }
      } catch { if (!disposed) setError(true); }
      finally { polling = false; }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 1000);
    const listeners = [
      listen("quit-requested", () => { setInteractionOpen(false); setResetConfirm(false); setQuit(true); }),
      listen("app-error", () => setError(true)),
      listen("timer-changed", () => void refresh()),
      listen<ReminderSnapshot>("reminder-due", event => {
        // Bring the info bar forward so the bubble is visible, but never steal focus.
        revision.current += 1;
        setReminder(event.payload);
        setInteractionOpen(false);
        setExpanded(true);
        if (settingsRef.current.reminderSound) playReminderChime();
      }),
      listen<ReminderSnapshot | null>("reminder-changed", event => setReminder(event.payload)),
      listen<Presence>("presence-changed", event => setPresence(event.payload)),
    ];
    return () => { disposed = true; window.clearInterval(interval); void Promise.all(listeners).then(items => items.forEach(unlisten => unlisten())); };
  }, []);

  useEffect(() => {
    const update = () => {
      const areas = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-hit]") ?? []).filter(el => getComputedStyle(el).visibility !== "hidden").map(el => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, radius: (Number(el.dataset.hit) || 0) * (el.classList.contains("pet-stage") || el.classList.contains("reference-hit") ? settings.petSize / 160 : 1) };
      });
      void invoke("set_hit_areas", { areas }).catch(() => setError(true));
    };
    update();
    const observer = new ResizeObserver(update);
    if (root.current) observer.observe(root.current);
    // Also follows the small breathing motion of the pet's hit target.
    const interval = window.setInterval(update, 200);
    return () => { observer.disconnect(); window.clearInterval(interval); };
  }, [quit, resetConfirm, interactionOpen, expanded, settings.petSize]);

  function collapse() {
    setExpanded(false); setInteractionOpen(false);
    physics.stage.current?.focus();
  }

  function interact(kind: Interaction) {
    if (performance.now() < reactionCooldown.current) return;
    reactionCooldown.current = performance.now() + 500;
    window.clearTimeout(reactionTimer.current);
    setReaction(kind);
    setMessage(interactionMessage(character.id, kind));
    reactionTimer.current = window.setTimeout(() => setReaction(null), 2200);
  }
  function closeInteractions() { setInteractionOpen(false); (expanded ? interactionEntry.current : physics.stage.current)?.focus(); }

  async function act(action: string) {
    if (acting.current) return;
    acting.current = true; setBusy(true);
    revision.current += 1;
    try { setTimer(await invoke<Snapshot>("timer_action", { action })); setError(false); return true; }
    catch { setError(true); return false; }
    finally { acting.current = false; setBusy(false); }
  }

  async function remind(action: "snooze" | "dismiss", minutes?: number) {
    if (acting.current) return;
    acting.current = true; setBusy(true);
    revision.current += 1;
    try { setReminder(await invoke<ReminderSnapshot | null>("reminder_action", { action, minutes })); setError(false); }
    catch { setError(true); }
    finally { acting.current = false; setBusy(false); }
  }

  function runReminder(id: ReminderActionId) {
    if (id === "snooze") { setSnoozeOpen(value => !value); return; }
    if (id === "dismiss") { void remind("dismiss"); return; }
    // Starting the next phase or skipping the break leaves the completed timer state,
    // and the backend clears the pending reminder with it.
    void act(id).then(ok => { if (ok) setReminder(null); });
  }

  const running = timer?.status === "running";
  const completed = timer?.status === "completed";
  const reminderDue = reminder?.status === "pending";
  const sleeping = Boolean(presence?.sleeping) && !reminderDue;
  const snooze = reminder ? snoozeSummary(reminder) : null;
  const speech = error ? speechLines.error : timer?.recovery ? recoveryMessage(timer.recoveryReason) : completed ? (timer.phase === "focus" ? speechLines.focusCompleted : speechLines.restCompleted) : reaction ? message : sleeping ? speechLines.sleeping : running ? (timer.phase === "focus" ? speechLines.focusing : speechLines.resting) : message;
  const action = timer ? primaryAction(timer) : { action: "start", label: "准备中" };

  return (
    <main ref={root} className={`pet-window ${expanded ? "is-expanded" : "is-compact"} ${settings.reducedMotion ? "reduce-motion" : ""}`} data-theme={theme} data-sleeping={sleeping ? "true" : "false"} style={{ "--pet-scale": settings.petSize / 160 } as React.CSSProperties} onKeyDown={event => { if (event.key === "Escape" && !quit && !resetConfirm && !interactionOpen && !snoozeOpen) { event.preventDefault(); collapse(); } }}>
      <div style={{ display: "contents" }} inert={quit || resetConfirm}>
      <section data-hit="22" className="speech-bubble" aria-live={expanded ? "polite" : "off"} aria-hidden={!expanded} inert={!expanded}
        onPointerDown={event => { if (event.button === 0) void getCurrentWindow().startDragging().catch(() => setError(true)); }} title="拖动气泡也可以移动小番茄">
        <p>{speech}</p><span className="speech-tail" aria-hidden="true" />
      </section>
      <button ref={physics.stage} data-hit="62" className="pet-stage" type="button" aria-label={`和${character.name}说话；按住拖动可移动`} aria-description="单击摸摸，双击展开或收起信息，按住拖动，右键打开互动；键盘 Enter 或空格切换信息" aria-expanded={expanded}
        onPointerDown={e => {
          if (e.button === 0) {
            drag.current = { x: e.screenX, y: e.screenY, moved: false };
            e.currentTarget.setPointerCapture(e.pointerId);
            physics.beginDrag(e);
          }
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d) return;
          physics.moveDrag(e);
          if (!d.moved && Math.hypot(e.screenX-d.x, e.screenY-d.y) > 5) {
            d.moved = true;
            lastDrag.current = performance.now();
            setReaction(null);
            physics.lift();
          }
        }}
        onPointerUp={e => { if (drag.current) physics.endDrag(e); }}
        onPointerCancel={() => { if (drag.current) drag.current.moved = true; physics.cancelDrag(); }}
        onContextMenu={e => { e.preventDefault(); setInteractionOpen(true); }}
        onDoubleClick={() => { if (performance.now() - lastDrag.current > 400) { setExpanded(value => !value); setInteractionOpen(false); } }}
        onClick={e => { if (e.detail === 0) { setExpanded(value => !value); setInteractionOpen(false); } else if (e.detail === 1 && !drag.current?.moved) interact("pet"); drag.current = null; }}>
        {(cartoonIds.includes(character.id) || artIds.includes(character.id)) && <span className="reference-hit" data-hit="18" aria-hidden="true" />}
        <span className="pet-depth"><span className={`tomato ${petMood(timer) === "focus" ? "is-focusing" : ""}`} data-character={character.id} data-mood={petMood(timer)} data-reaction={reaction ?? undefined}><PetFeatures character={character.id} />
        {reaction && <span className="pet-sparkles" aria-hidden="true"><i>♡</i><i>✦</i><i>♡</i></span>}
        </span></span>
        {sleeping && <span className="sleep-zzz" aria-hidden="true">Zzz</span>}
      </button>
      <section data-hit="20" className="timer-card" aria-label="计时器" aria-hidden={!expanded} inert={!expanded}>
        <div className="timer-copy"><span className="timer-state">{timer ? `${phaseLabel(timer.phase)} · ${running ? "进行中" : timer.status === "paused" ? "已暂停" : completed ? "已完成" : "准备好了"}` : "正在准备"}</span><strong>{formatTime(timer?.remainingSeconds ?? 1500)}</strong></div>
        <div className="timer-actions">
          {!reminderDue && <button className="primary-action" disabled={!timer || busy} onClick={() => void act(action.action)}>{action.label}</button>}
          <button className="icon-action" disabled={!timer || busy} onClick={() => { if (timer?.status === "running" || timer?.status === "paused") setResetConfirm(true); else void act(completed && timer?.phase === "focus" ? "skip" : "reset"); }} aria-label={completed ? "跳过，回到专注" : "提前结束并重置"} title={completed ? "跳过，回到专注" : "提前结束并重置"}>↻</button>
        </div>
        <div className="timer-progress" data-rest={timer?.phase !== "focus"} role="progressbar" aria-label="本轮进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPercent(timer))}><span style={{ width: `${progressPercent(timer)}%` }} /></div>
      </section>
      {reminder && <section data-hit="20" className={`reminder-panel ${reminderDue ? "is-pending" : "is-snoozed"}`} aria-label={`${character.name}的提醒`} aria-hidden={!expanded} inert={!expanded}
        onKeyDown={event => { if (event.key === "Escape" && snoozeOpen) { event.preventDefault(); setSnoozeOpen(false); } }}>
        <p data-hit="6" className="reminder-message" aria-live="polite">{reminderMessage(reminder, character.name)}</p>
        {snooze && <span data-hit="6" className="reminder-snooze-status">已延后，{snooze}</span>}
        <div data-hit="12" className="reminder-actions">{reminderActions(reminder).map(item => item.id === "snooze"
          ? <button key={item.id} data-hit="12" type="button" className="reminder-snooze" disabled={busy} aria-expanded={snoozeOpen} onClick={() => setSnoozeOpen(value => !value)}>{item.label}</button>
          : <button key={item.id} data-hit="12" type="button" className={`reminder-${item.id}`} disabled={busy} onClick={() => runReminder(item.id)}>{item.label}</button>)}</div>
        {snoozeOpen && <div data-hit="12" className="reminder-snooze-options" role="group" aria-label="延后提醒时间">{snoozeOptions.map(minutes => <button key={minutes} data-hit="12" type="button" disabled={busy} onClick={() => void remind("snooze", minutes)}>{minutes} 分钟</button>)}</div>}
      </section>}
      <footer data-hit="8" className="runtime-status" aria-hidden={!expanded} inert={!expanded}><span>已完成 {count} 次</span><button ref={interactionEntry} className="settings-entry" type="button" aria-label="打开互动" aria-expanded={interactionOpen} onClick={() => setInteractionOpen(value => !value)}>♡ 互动</button><button className="settings-entry" type="button" aria-label="打开设置" title="设置" onClick={() => void invoke("open_settings").catch(() => setError(true))}>⚙ 设置</button><button className="settings-entry" type="button" aria-label="收起信息栏" onClick={collapse}>收起</button></footer>
      {interactionOpen && <section ref={interactionPanel} data-hit="18" className="pet-interactions" aria-label="伙伴互动" onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); closeInteractions(); } }}>
        <div className="interaction-heading"><strong>和{character.name}待一会儿</strong><button type="button" aria-label="关闭互动" onClick={closeInteractions}>×</button></div>
        <div className="interaction-options">{([{ id: "pet", label: "摸摸", icon: "♡" }, { id: "wave", label: "打招呼", icon: "☀" }, { id: "stretch", label: "伸懒腰", icon: "↟" }] as const).map(item => <button type="button" key={item.id} onClick={() => { interact(item.id); closeInteractions(); }}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}</div>
        <p className="interaction-hint">点击角色也能摸摸它，按住可以拖动。<br />互动不会暂停或重置你的计时。</p>
      </section>}
      </div>
      {quit && <ConfirmDialog title="退出小番茄" confirmLabel="保存并退出" onCancel={() => setQuit(false)} onConfirm={() => void invoke("quit_app").catch(() => setError(true))}>先休息一下？计时进度会保存，下次回来可以继续。</ConfirmDialog>}
      {resetConfirm && <ConfirmDialog title="结束这一轮？" cancelLabel="继续这一轮" confirmLabel="结束并重置" busy={busy} onCancel={() => setResetConfirm(false)} onConfirm={() => { void act("reset").then(ok => { if (ok) setResetConfirm(false); }); }}>这一轮不会计入已完成次数。想稍后继续，可以先取消再暂停。</ConfirmDialog>}
    </main>
  );
}
export default App;
