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
import "./characterAura.css";
import "./characterMood.css";
import { reminderActions, reminderMessage, snoozeOptions, snoozeSummary, type ReminderActionId, type ReminderSnapshot } from "./reminder";
import { characterLines, speechLines } from "./lines.ts";
import { playReminderChime } from "./sound.ts";
import type { Presence } from "./presence.ts";
import "./reminder.css";
import { createStateStore, type StateTransport } from "./stateStore";
import { applyGrowthEvent, createInitialGrowthState, type GrowthEvent, type GrowthState } from "./growth";
import {
  createInitialAmbientHistory,
  growthEventFromCompletion,
  normalizeAmbientHistory,
  normalizeGrowthState,
  trimAppliedEventIds,
  type AmbientHistory,
  type CompletionRecord,
} from "./growthStore";
import { normalizeOnboardingState, reduceOnboarding, chooseOnboardingPrompt, type OnboardingEvent, type OnboardingState } from "./onboarding";
import { onboardingView, type OnboardingView } from "./onboardingView";
import OnboardingPanel from "./OnboardingPanel";
import { finishRestRitual, skipRestRitualStep, startRestRitual, tickRestRitual, type RestRitualState } from "./restRitual";
import { restRitualView } from "./restRitualView";
import RestRitualPanel from "./RestRitualPanel";
import { assessCompanion } from "./companionWiring";
import { ambientBubble, ambientCandidate, rememberReaction } from "./ambientWiring";
import { planAppRender } from "./renderPlan";
import { effectiveReducedMotion } from "./reducedMotion";
import { pollDelay } from "./polling";
import { restRitualLines } from "./lines.ts";
import { growthView } from "./growthView";
import CelebrationView from "./Celebration";
import { celebrationForFirstFocus, celebrationForStageUp, type Celebration as CelebrationMoment } from "./celebrationMoments";
import { paletteVars } from "./characterPalette";
import GrowthAccents from "./GrowthAccents";
import { growthAccent } from "./growthAccentModel";

/** 持久化命令的薄封装：stateStore 只认 get/set，不直接依赖 Tauri。 */
const stateTransport: StateTransport = {
  get: (key: string) => invoke<string | null>("state_get", { key }),
  set: (key: string, value: string) => invoke<void>("state_set", { key, value }),
};
const growthStore = createStateStore<GrowthState>(stateTransport, {
  key: "growth.state",
  schemaVersion: 1,
  normalize: normalizeGrowthState,
  createDefault: createInitialGrowthState,
});
const onboardingStore = createStateStore<OnboardingState>(stateTransport, {
  key: "onboarding.state",
  schemaVersion: 1,
  normalize: value => normalizeOnboardingState(value),
  createDefault: () => normalizeOnboardingState(null),
});
const ambientStore = createStateStore<AmbientHistory>(stateTransport, {
  key: "ui.ambient",
  schemaVersion: 1,
  normalize: normalizeAmbientHistory,
  createDefault: createInitialAmbientHistory,
});
/** 每次启动只记录一次 launch；StrictMode 在开发态会重复挂载，因此放在模块作用域。 */
let launchRecorded = false;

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
  const reducedMotion = effectiveReducedMotion(settings.reducedMotion, query => window.matchMedia(query));
  const physics = usePetPhysics(reducedMotion, settings.petSize);
  const character = getCharacter(settings.character);
  const [growth, setGrowth] = useState<GrowthState>(createInitialGrowthState);
  const growthRef = useRef(growth);
  useEffect(() => { growthRef.current = growth; }, [growth]);
  const [ambientHistory, setAmbientHistory] = useState<AmbientHistory>(createInitialAmbientHistory);
  const ambientRef = useRef(ambientHistory);
  useEffect(() => { ambientRef.current = ambientHistory; }, [ambientHistory]);
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const onboardingRef = useRef<OnboardingState | null>(null);
  useEffect(() => { onboardingRef.current = onboarding; }, [onboarding]);
  const [onboardingPrompt, setOnboardingPrompt] = useState<OnboardingView | null>(null);
  const onboardingPromptRef = useRef<OnboardingView | null>(null);
  useEffect(() => { onboardingPromptRef.current = onboardingPrompt; }, [onboardingPrompt]);
  const [ritual, setRitual] = useState<RestRitualState | null>(null);
  const ritualRef = useRef<RestRitualState | null>(null);
  useEffect(() => { ritualRef.current = ritual; }, [ritual]);
  const [renderPaused, setRenderPaused] = useState(false);
  const renderPausedRef = useRef(false);
  const presenceRef = useRef<Presence | null>(null);
  const lastActivity = useRef(performance.now());
  const interacting = useRef(false);
  const [storesReady, setStoresReady] = useState(false);
  const [persistError, setPersistError] = useState(false);
  const [celebration, setCelebration] = useState<CelebrationMoment | null>(null);
  /** Esc 只收起本轮引导，不写任何状态；真正的“跳过”必须由用户点按钮。 */
  const onboardingDismissedRef = useRef(false);
  const promptKeyRef = useRef("");
  const growthSnapshot = growthView(growth);

  /** 轮询节奏依赖最新的 render/settle 状态，state 在空依赖 effect 里是陈旧闭包，所以同步维护 ref。 */
  function applyRenderPaused(value: boolean) {
    renderPausedRef.current = value;
    setRenderPaused(value);
  }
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

  // 成长 / 首次引导 / 环境反应历史：启动时读一次，之后按事件写回。
  function adoptStoredState(storedGrowth: GrowthState, storedOnboarding: OnboardingState, storedAmbient: AmbientHistory) {
    growthRef.current = storedGrowth;
    setGrowth(storedGrowth);
    ambientRef.current = storedAmbient;
    setAmbientHistory(storedAmbient);
    if (launchRecorded) {
      onboardingRef.current = storedOnboarding;
      setOnboarding(storedOnboarding);
    } else {
      launchRecorded = true;
      applyOnboarding({ type: "launch" }, storedOnboarding);
    }
    // 读失败时 store 会拒绝后续写入，界面必须能看到“没有保存成功”，而不是静默清零。
    setPersistError(growthStore.health().fellBack || onboardingStore.health().fellBack || ambientStore.health().fellBack);
  }

  useEffect(() => {
    let disposed = false;
    void (async () => {
      const [storedGrowth, storedOnboarding, storedAmbient] = await Promise.all([growthStore.load(), onboardingStore.load(), ambientStore.load()]);
      if (disposed) return;
      adoptStoredState(storedGrowth, storedOnboarding, storedAmbient);
      setStoresReady(true);
    })();
    return () => { disposed = true; };
  }, []);

  // 备份恢复会换掉数据库文件并发出 timer-changed：两个 webview 都必须重读状态，
  // 否则桌宠窗口会拿着恢复前的内存快照继续写回，把恢复结果又覆盖掉。
  useEffect(() => {
    let disposed = false;
    const listener = listen("timer-changed", () => {
      void (async () => {
        const [storedGrowth, storedOnboarding, storedAmbient] = await Promise.all([
          growthStore.reload(),
          onboardingStore.reload(),
          ambientStore.reload(),
        ]);
        if (disposed) return;
        adoptStoredState(storedGrowth, storedOnboarding, storedAmbient);
        setStoresReady(true);
      })();
    });
    return () => { disposed = true; void listener.then(unlisten => unlisten()); };
  }, []);

  // 引导只在安全时刻出现：专注进行中、有未处理提醒、全屏或打盹时都不打扰。
  function quietHoursActive(): boolean {
    const current = settingsRef.current;
    if (!current.quietHours) return false;
    const now = new Date();
    const minute = now.getHours() * 60 + now.getMinutes();
    const start = current.quietStartMinutes;
    const end = current.quietEndMinutes;
    if (start === end) return false;
    return start < end ? minute >= start && minute < end : minute >= start || minute < end;
  }

  useEffect(() => {
    if (!onboarding || !storesReady) { setOnboardingPrompt(null); return; }
    const prompt = chooseOnboardingPrompt(onboarding, {
      nowMs: Date.now(),
      focusRunning: timer?.status === "running",
      reminderPending: reminder?.status === "pending",
      hidden: Boolean(presence?.autoHidden || presence?.fullscreen),
      // 连续三次启动都被忽略之后就不再弹引导：宁可少打扰，也不做永久的开场墙。
      suppressed:
        (onboarding.stage === "in_progress" && onboarding.launches > 3) ||
        onboardingDismissedRef.current ||
        timer?.status === "paused" ||
        timer?.status === "completed" ||
        quietHoursActive() ||
        !storesReady,
    });
    if (!prompt) { setOnboardingPrompt(null); return; }
    // 遥测与评分询问目前没有可执行的动作（仓库里既没有评分入口，也没有遥测实现）；
    // 先不外露，只保留能真正生效的“开机自动出现”。
    if (prompt.kind === "ask" && prompt.ask !== "autostart") { setOnboardingPrompt(null); return; }
    const view = onboardingView(prompt);
    // 轮询每秒都会重算；内容不变时不要制造新对象，避免每秒无谓重渲染。
    const key = JSON.stringify(view);
    if (key !== promptKeyRef.current) {
      promptKeyRef.current = key;
      setOnboardingPrompt(view);
    }
    if (view.kind === "ask" && onboarding.askShownAtLaunch !== onboarding.launches) {
      applyOnboarding({ type: "ask_shown", ask: view.ask }, onboarding);
    }
  }, [onboarding, timer?.status, reminder?.status, presence]);

  useEffect(() => {
    let disposed = false;
    let polling = false;
    let timerId: number | null = null;
    // 单条自续的 setTimeout 链：正常 1 秒，失焦 1.5 秒，idle settle 后 3 秒，
    // 窗口隐藏 5 秒，动作进行中 0.5 秒。永不同时存在两条链，disposed 处处受检。
    const cancelPending = () => {
      if (timerId !== null) { window.clearTimeout(timerId); timerId = null; }
    };
    const scheduleNext = () => {
      if (disposed) return;
      cancelPending();
      const plan = pollDelay({
        hidden: Boolean(presenceRef.current?.fullscreen || presenceRef.current?.autoHidden) || document.visibilityState === "hidden",
        settled: renderPausedRef.current,
        busy: acting.current || polling,
        focused: document.hasFocus(),
      });
      timerId = window.setTimeout(() => { timerId = null; void refresh(); }, plan.delayMs);
    };
    const refresh = async () => {
      cancelPending();
      if (disposed || polling) return;
      if (acting.current) { scheduleNext(); return; }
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
        if (!disposed && !acting.current && startedAtRevision === revision.current) {
          setTimer(snapshot); setCount(runtime.completedSessions); setReminder(pending); setPresence(currentPresence); setError(false);
          presenceRef.current = currentPresence;
          updateRenderPlan(snapshot, currentPresence);
          updateAmbient(snapshot, pending, currentPresence);
        }
      } catch { if (!disposed) setError(true); }
      finally { polling = false; if (!disposed) scheduleNext(); }
    };
    void refresh();
    const wake = () => { cancelPending(); void refresh(); };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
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
      listen<Presence>("presence-changed", event => { presenceRef.current = event.payload; setPresence(event.payload); }),
    ];
    return () => {
      disposed = true;
      cancelPending();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      void Promise.all(listeners).then(items => items.forEach(unlisten => unlisten()));
    };
  }, []);

  // 完成一轮专注/休息后记入成长档案；历史行 id 保证重启后不重复计数。
  useEffect(() => {
    if (timer?.status !== "completed" || !storesReady) return;
    void (async () => {
      try {
        // 回看最近 7 天：窗口被节流、系统时钟回拨或跨过 24h 的完成也能补记；
        // 已应用的 id 会跳过，因此重复观察不会重复计数。
        const records = await invoke<CompletionRecord[]>("timer_history", { days: 7 });
        const events = records.map(growthEventFromCompletion).filter((event): event is GrowthEvent => event !== null);
        let next = growthRef.current;
        let applied = false;
        let celebrated = false;
        let lastFocusAtMs: number | null = null;
        for (const event of events) {
          if (next.appliedEventIds.includes(event.id)) continue;
          const previous = next;
          next = applyGrowthEvent(next, event);
          applied = true;
          if (event.kind === "focus_completed") {
            lastFocusAtMs = event.atMs;
            if (!celebrated) {
              const moment = celebrationForStageUp(previous, next) ?? celebrationForFirstFocus(previous, next);
              if (moment) { setCelebration(moment); setExpanded(true); celebrated = true; }
            }
          }
        }
        if (!applied) return;
        next = trimAppliedEventIds(next);
        growthRef.current = next;
        setGrowth(next);
        growthStore.save(next).then(() => setPersistError(false)).catch(() => setPersistError(true));
        if (lastFocusAtMs !== null) {
          const history: AmbientHistory = { ...ambientRef.current, lastFocusCompletedAt: lastFocusAtMs };
          ambientRef.current = history;
          setAmbientHistory(history);
          ambientStore.save(history).then(() => setPersistError(false)).catch(() => setPersistError(true));
          applyOnboarding({ type: "focus_completed", nowMs: lastFocusAtMs });
        }
      } catch { /* 读取历史失败时下一次轮询会重试 */ }
    })();
  }, [timer?.status, timer?.phase, storesReady]);

  // 小休息仪式自己走秒；面板只读 view，不自己计时。
  useEffect(() => {
    if (!ritual || ritual.status !== "running") return;
    const interval = window.setInterval(() => {
      setRitual(current => (current && current.status === "running" ? tickRestRitual(current, 1) : current));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [ritual === null, ritual?.status]);

  // 仪式收尾时把结果说给用户听：完成是件值得看见的小事，提前结束也不留遗憾。
  const previousRitualStatus = useRef<string | null>(null);
  useEffect(() => {
    const status = ritual?.status ?? null;
    const previous = previousRitualStatus.current;
    previousRitualStatus.current = status;
    if (previous === "running" && status === "completed") {
      applyRenderPaused(false);
      setMessage(restRitualLines.completedMessage);
      setReaction("wave");
      window.clearTimeout(reactionTimer.current);
      reactionTimer.current = window.setTimeout(() => setReaction(null), 2200);
    } else if (previous === "running" && status === "ended") {
      setMessage(restRitualLines.endedMessage);
    }
  }, [ritual?.status]);

  function applyOnboarding(event: OnboardingEvent, base?: OnboardingState) {
    const current = base ?? onboardingRef.current;
    if (!current) return;
    const next = reduceOnboarding(current, event);
    onboardingRef.current = next;
    setOnboarding(next);
    onboardingStore.save(next).then(() => setPersistError(false)).catch(() => setPersistError(true));
  }

  function updateRenderPlan(snapshot: Snapshot, currentPresence: Presence | null) {
    const plan = planAppRender({
      visible: document.visibilityState !== "hidden",
      hidden: Boolean(currentPresence?.fullscreen || currentPresence?.autoHidden),
      timerStatus: snapshot.status,
      timerPhase: snapshot.phase,
      interacting: interacting.current,
      reducedMotion: effectiveReducedMotion(settingsRef.current.reducedMotion, query => window.matchMedia(query)),
      nowMs: performance.now(),
      lastActivityMs: lastActivity.current,
    });
    // 隐藏或空闲 settle 之后把 CSS 动画一起停掉，避免看不见的呼吸/眨眼继续占 CPU。
    applyRenderPaused(!plan.shouldAnimate);
  }

  function updateAmbient(snapshot: Snapshot, pending: ReminderSnapshot | null, currentPresence: Presence | null) {
    if (ritualRef.current || onboardingPromptRef.current) return;
    const now = new Date();
    const assessment = assessCompanion({
      timer: { status: snapshot.status, phase: snapshot.phase },
      quietHours: { enabled: settingsRef.current.quietHours, startMinute: settingsRef.current.quietStartMinutes, endMinute: settingsRef.current.quietEndMinutes },
      minuteOfDay: now.getHours() * 60 + now.getMinutes(),
      presence: currentPresence ? { sleeping: currentPresence.sleeping, hidden: currentPresence.autoHidden, fullscreen: currentPresence.fullscreen } : null,
      reminderPending: pending?.status === "pending",
      nowMs: now.getTime(),
    });
    if (!assessment.effects.ambient) return;
    const history = ambientRef.current;
    const reaction = ambientCandidate({
      now,
      mode: assessment.mode,
      suppressed: !assessment.effects.ambient,
      focusCount: growthRef.current.focusCompleted,
      breakCount: growthRef.current.breakCompleted,
      lastFocusCompletedAt: history.lastFocusCompletedAt,
      lastReactionAt: history.lastReactionAt,
      seenReactionKeys: history.seenReactionKeys,
    });
    if (!reaction) return;
    const bubble = ambientBubble(reaction);
    if (bubble) {
      // 反应动画是一次性的；若窗口正处在 idle settle，先恢复绘制再播放。
      applyRenderPaused(false);
      window.clearTimeout(reactionTimer.current);
      setMessage(bubble);
      setReaction("wave");
      reactionTimer.current = window.setTimeout(() => setReaction(null), 2200);
    }
    // 里程碑值得被看见一次；时段反应只闪一下星光，不主动弹开信息栏。
    if (reaction.kind === "milestone") setExpanded(true);
    const next: AmbientHistory = {
      ...history,
      seenReactionKeys: rememberReaction(history.seenReactionKeys, reaction),
      lastReactionAt: now.getTime(),
    };
    ambientRef.current = next;
    setAmbientHistory(next);
    ambientStore.save(next).then(() => setPersistError(false)).catch(() => setPersistError(true));
  }

  function onboardingPrimary() {
    const view = onboardingPromptRef.current;
    if (!view || view.kind !== "step") return;
    if (view.stepIndex < view.stepCount - 1) { applyOnboarding({ type: "advance" }); return; }
    // 末步“开始专注”：沿用计时器当前允许的动作，避免暂停/已完成状态下点出错误。
    applyOnboarding({ type: "advance" });
    setOnboardingPrompt(null);
    focusPet();
    const nextAction = timer ? primaryAction(timer).action : "start";
    void act(nextAction);
  }

  function onboardingSecondary() {
    onboardingDismissedRef.current = false;
    applyOnboarding({ type: "skip_all" });
    setOnboardingPrompt(null);
    focusPet();
  }

  /** Esc 只收起本轮引导，不写任何状态，也不把询问永久判死。 */
  function onboardingEscape() {
    onboardingDismissedRef.current = true;
    setOnboardingPrompt(null);
    focusPet();
  }

  async function onboardingAccept() {
    const view = onboardingPromptRef.current;
    if (!view || view.kind !== "ask") return;
    setOnboardingPrompt(null);
    focusPet();
    // 只有“开机自动出现”需要立刻落到设置里；其余询问只记录在本地，不联网。
    if (view.ask === "autostart") {
      try {
        const result = await invoke<{ settings: Settings; warning: string | null }>("save_settings", { settings: { ...settingsRef.current, launchOnStartup: true } });
        // 没真正生效（例如此系统不允许注册自启）就不记答案，下次还能再问，也不会误导。
        if (result.warning) { setPersistError(true); return; }
        setSettings(result.settings);
        setPersistError(false);
      } catch { setPersistError(true); return; }
    }
    applyOnboarding({ type: "ask_response", ask: view.ask, response: "accepted" });
  }

  function onboardingDecline() {
    const view = onboardingPromptRef.current;
    if (!view || view.kind !== "ask") return;
    applyOnboarding({ type: "ask_response", ask: view.ask, response: "declined" });
    setOnboardingPrompt(null);
    focusPet();
  }

  /** 关闭模态浮层后把键盘焦点还给桌宠，避免焦点掉回 body。 */
  function focusPet() {
    window.setTimeout(() => physics.stage.current?.focus(), 0);
  }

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
  }, [quit, resetConfirm, interactionOpen, expanded, settings.petSize, ritual === null, onboardingPrompt === null, celebration === null, renderPaused]);

  function collapse() {
    setExpanded(false); setInteractionOpen(false);
    physics.stage.current?.focus();
  }

  function interact(kind: Interaction) {
    if (performance.now() < reactionCooldown.current) return;
    applyRenderPaused(false);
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
  const speech = error || persistError ? speechLines.error : timer?.recovery ? recoveryMessage(timer.recoveryReason) : completed ? (timer.phase === "focus" ? speechLines.focusCompleted : speechLines.restCompleted) : reaction ? message : sleeping ? speechLines.sleeping : running ? (timer.phase === "focus" ? speechLines.focusing : speechLines.resting) : message;
  const action = timer ? primaryAction(timer) : { action: "start", label: "准备中" };

  return (
    <main ref={root} className={`pet-window ${expanded ? "is-expanded" : "is-compact"} ${reducedMotion ? "reduce-motion" : ""}`} data-theme={theme} data-sleeping={sleeping ? "true" : "false"} data-render-paused={renderPaused ? "true" : "false"} style={{ "--pet-scale": settings.petSize / 160 } as React.CSSProperties}
      onPointerDownCapture={() => { lastActivity.current = performance.now(); interacting.current = true; applyRenderPaused(false); }}
      onPointerMove={() => { lastActivity.current = performance.now(); applyRenderPaused(false); }}
      onPointerUpCapture={() => { lastActivity.current = performance.now(); interacting.current = false; applyRenderPaused(false); }}
      onKeyDown={event => { if (event.key === "Escape" && !quit && !resetConfirm && !interactionOpen && !snoozeOpen && !ritual && !onboardingPrompt) { event.preventDefault(); collapse(); } }}>
      <div style={{ display: "contents" }} inert={quit || resetConfirm || Boolean(ritual) || Boolean(onboardingPrompt)}>
      <section data-hit="22" className="speech-bubble" aria-live={expanded ? "polite" : "off"} aria-hidden={!expanded} inert={!expanded}
        onPointerDown={event => { if (event.button === 0) void getCurrentWindow().startDragging().catch(() => setError(true)); }} title="拖动气泡也可以移动小番茄">
        <p>{speech}</p><span className="speech-tail" aria-hidden="true" />
      </section>
      <button ref={physics.stage} data-hit="62" className="pet-stage" type="button" aria-label={`和${character.name}说话；按住拖动可移动`} aria-description="单击摸摸，双击展开或收起信息，按住拖动，右键打开互动；键盘 Enter 或空格切换信息" aria-expanded={expanded}
        style={paletteVars(character.id) as React.CSSProperties}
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
        <span className="character-ground-shadow" aria-hidden="true" />
        {(cartoonIds.includes(character.id) || artIds.includes(character.id)) && <span className="reference-hit" data-hit="18" aria-hidden="true" />}
        <span className="pet-depth"><span className={`tomato ${petMood(timer) === "focus" ? "is-focusing" : ""}`} data-character={character.id} data-mood={petMood(timer)} data-reaction={reaction ?? undefined}><PetFeatures character={character.id} />
        {reaction && <span className="pet-sparkles" aria-hidden="true"><i>♡</i><i>✦</i><i>♡</i></span>}
        </span></span>
        <GrowthAccents accent={growthAccent(growth)} reducedMotion={reducedMotion} />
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
        {completed && timer?.phase === "focus" && !ritual && <button data-hit="12" type="button" className="ritual-entry" onClick={() => { setSnoozeOpen(false); setRitual(startRestRitual()); }}>{restRitualLines.title}</button>}
        {snoozeOpen && <div data-hit="12" className="reminder-snooze-options" role="group" aria-label="延后提醒时间">{snoozeOptions.map(minutes => <button key={minutes} data-hit="12" type="button" disabled={busy} onClick={() => void remind("snooze", minutes)}>{minutes} 分钟</button>)}</div>}
      </section>}
      <footer data-hit="8" className="runtime-status" aria-hidden={!expanded} inert={!expanded}><span title={`${growthSnapshot.stageLabel} · ${growthSnapshot.stageNote}`}>已完成 {count} 次 · {growthSnapshot.stageLabel}</span><button ref={interactionEntry} className="settings-entry" type="button" aria-label="打开互动" aria-expanded={interactionOpen} onClick={() => setInteractionOpen(value => !value)}>♡ 互动</button><button className="settings-entry" type="button" aria-label="打开设置" title="设置" onClick={() => void invoke("open_settings").catch(() => setError(true))}>⚙ 设置</button><button className="settings-entry" type="button" aria-label="收起信息栏" onClick={collapse}>收起</button></footer>
      {interactionOpen && <section ref={interactionPanel} data-hit="18" className="pet-interactions" aria-label="伙伴互动" onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); closeInteractions(); } }}>
        <div className="interaction-heading"><strong>和{character.name}待一会儿</strong><button type="button" aria-label="关闭互动" onClick={closeInteractions}>×</button></div>
        <div className="interaction-options">{([{ id: "pet", label: "摸摸", icon: "♡" }, { id: "wave", label: "打招呼", icon: "☀" }, { id: "stretch", label: "伸懒腰", icon: "↟" }] as const).map(item => <button type="button" key={item.id} onClick={() => { interact(item.id); closeInteractions(); }}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}</div>
        {!ritual && <button type="button" className="ritual-entry" onClick={() => { setInteractionOpen(false); setExpanded(true); setRitual(startRestRitual()); }}>{restRitualLines.title}</button>}
        <p className="interaction-hint">点击角色也能摸摸它，按住可以拖动。<br />互动不会暂停或重置你的计时。</p>
      </section>}
      </div>
      {celebration && <CelebrationView celebration={celebration} reducedMotion={reducedMotion} onDone={() => { setCelebration(null); focusPet(); }} />}
      {onboardingPrompt && <OnboardingPanel view={onboardingPrompt} onPrimary={onboardingPrimary} onSecondary={onboardingSecondary} onAccept={onboardingAccept} onDecline={onboardingDecline} onEscape={onboardingEscape} />}
      {ritual && <RestRitualPanel view={restRitualView(ritual)} reducedMotion={reducedMotion} onSkipStep={() => setRitual(current => (current ? skipRestRitualStep(current) : current))} onFinishEarly={() => setRitual(current => (current ? finishRestRitual(current, "ended") : current))} onRestart={() => setRitual(startRestRitual())} onDone={() => { setRitual(null); focusPet(); }} />}
      {quit && <ConfirmDialog title="退出小番茄" confirmLabel="保存并退出" onCancel={() => setQuit(false)} onConfirm={() => void invoke("quit_app").catch(() => setError(true))}>先休息一下？计时进度会保存，下次回来可以继续。</ConfirmDialog>}
      {resetConfirm && <ConfirmDialog title="结束这一轮？" cancelLabel="继续这一轮" confirmLabel="结束并重置" busy={busy} onCancel={() => setResetConfirm(false)} onConfirm={() => { void act("reset").then(ok => { if (ok) setResetConfirm(false); }); }}>这一轮不会计入已完成次数。想稍后继续，可以先取消再暂停。</ConfirmDialog>}
    </main>
  );
}
export default App;
