import { useEffect, useId, useState, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { defaultSettings, numberFields, timeFields, validateSettings, minutesToTime, timeToMinutes, type Settings, type SettingsDraft, type NumberKey, type TimeKey } from "./settings";
import { useColorTheme } from "./appearance";
import "./SettingsPanel.css";
import PetFeatures from "./PetFeatures";
import { characters, cartoonIds } from "./characters";
import { paletteVars } from "./characterPalette";
import BackupPanel from "./BackupPanel";
import StatsPanel from "./StatsPanel";
import GrowthPanel from "./GrowthPanel";
import AboutCard from "./AboutCard";
import { growthView } from "./growthView";
import { createInitialGrowthState, type GrowthState } from "./growth";
import { normalizeGrowthState } from "./growthStore";
import CharacterPacks from "./CharacterPacks";
import { addPackEntry, clampIssues, emptyPackList, fitPackList, normalizePackList, removePackEntry, type PackEntry, type PackList } from "./packStore";
import { parseCharacterPack, type ValidationIssue } from "./characterPack";
import { packUiLines } from "./lines";
import { createStateStore, type StateStore } from "./stateStore";

const tabs = [{ id: "characters", label: "伙伴小屋", icon: "♡" }, { id: "pack", label: packUiLines.tabLabel, icon: "▦" }, { id: "timer", label: "专注与休息", icon: "◷" }, { id: "reminder", label: "提醒", icon: "◔" }, { id: "appearance", label: "外观与陪伴", icon: "☀" }, { id: "stats", label: "统计", icon: "▥" }, { id: "growth", label: "成长", icon: "✿" }, { id: "data", label: "数据", icon: "▤" }, { id: "general", label: "通用", icon: "⚙" }] as const;
type Tab = typeof tabs[number]["id"];

/** 内置角色 id 不能被角色包 manifest 复用；校验器自己不导入角色表，由调用方传入。 */
const reservedPackIds: readonly string[] = characters.map(item => item.id);

/** FNV-1a 32 位散列：只给读不出合法声明 id 的坏清单生成稳定的本地条目键。 */
function importTextKey(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** 读取失败清单里声明的文本字段；类型或长度不合规时返回 null，交给占位文案。 */
function declaredText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  if (value.trim().length === 0 || value.length > maxLength) return null;
  return value;
}

function invalidPackEntry(text: string, errors: ValidationIssue[], checkedAtMs: number): { entry: PackEntry; dropped: number } {
  // 校验失败时仍尽量显示作者声明的字段；JSON 本身坏了就只用占位文案。
  let declared: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) declared = parsed as Record<string, unknown>;
  } catch { declared = {}; }
  const declaredId = declaredText(declared.id, 64);
  // 逐条保留校验器返回的问题；`path` 拼进 message，因为清单结构里只有 code/message。
  // 写入前就按上限夹取，保证“写得进去的清单一定读得回来”。
  const clamped = clampIssues(errors.map(issue => ({ code: issue.code, message: `${issue.path} · ${issue.message}` })));
  return {
    entry: {
      id: declaredId !== null && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(declaredId) ? declaredId : `invalid-${importTextKey(text)}`,
      name: declaredText(declared.name, 80) ?? packUiLines.importUnnamed,
      version: declaredText(declared.version, 64) ?? packUiLines.importUnknown,
      author: declaredText(declared.author, 80) ?? packUiLines.importUnknown,
      license: declaredText(declared.license, 32) ?? packUiLines.importUnknown,
      checkedAtMs,
      issues: clamped.issues,
      status: "invalid",
    },
    dropped: clamped.dropped,
  };
}

/**
 * 把一份 manifest 文本变成清单记录：成功时取校验后的 manifest 字段；失败时同样记录
 * 一条“格式有问题”的条目，问题列表原样保留。只校验单份 manifest JSON，不读目录。
 */
function packEntryFromImport(text: string, checkedAtMs: number): { entry: PackEntry; dropped: number } {
  const result = parseCharacterPack(text, { reservedIds: reservedPackIds });
  if (result.ok) {
    return { entry: { id: result.value.id, name: result.value.name, version: result.value.version, author: result.value.author, license: result.value.license, checkedAtMs, issues: [], status: "valid" }, dropped: 0 };
  }
  return invalidPackEntry(text, result.errors, checkedAtMs);
}

export default function SettingsPanel() {
  const [draft, setDraft] = useState<SettingsDraft>(defaultSettings);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [collection, setCollection] = useState<"all" | "original" | "cartoon">("all");
  const [tab, setTab] = useState<Tab>("timer");
  const [busy, setBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [growth, setGrowth] = useState<GrowthState>(createInitialGrowthState);
  const [packs, setPacks] = useState<PackList>(emptyPackList);
  /** 清单存档读不回来（store 已进入拒绝写入状态）时，页面必须给出清空恢复入口。 */
  const [packStoreIssue, setPackStoreIssue] = useState(false);
  const dirtyRef = useRef(false);
  const saving = useRef(false);
  const packStoreRef = useRef<StateStore<PackList> | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const content = useRef<HTMLDivElement>(null);
  /** tab 与 tabpanel 共用的 id 前缀：每个 tab 的 id 与内容区的 aria-labelledby 由同一份命名派生。 */
  const tabsId = useId();
  /** roving tabindex 的落点：只有选中的 tab 在 Tab 序列里，切换后由键盘焦点跟进。 */
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /** 分类导航与内容区共用的 id：tab 按钮用 aria-controls 指到内容区（视觉不变）。 */
  const contentId = useId();
  const theme = useColorTheme(draft.theme);
  // 角色数量由 characters 派生，避免加角色后仍显示旧的“25 / 15 / 10”。
  const cartoonCount = cartoonIds.length;
  const originalCount = characters.length - cartoonCount;
  const dirty = saved !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  const validation = validateSettings(draft);

  async function load() {
    try { const next = await invoke<Settings>("get_settings"); setSaved(next); setDraft(next); setNotice(""); setFailed(false); }
    catch { setFailed(true); setNotice("暂时无法读取设置，请重试。"); }
  }
  useEffect(() => { void load(); }, []);
  // 桌宠窗口也会写设置（例如引导里接受“开机自动出现”）。设置窗口必须跟随，
  // 否则用户下一次保存自己的草稿会把刚生效的值静默改回去。
  useEffect(() => {
    let disposed = false;
    const listener = listen<Settings>("settings-changed", event => {
      if (disposed) return;
      setSaved(event.payload);
      if (!dirtyRef.current) setDraft(event.payload);
    });
    return () => { disposed = true; void listener.then(unlisten => unlisten()); };
  }, []);
  useEffect(() => { content.current?.scrollTo({ top: 0 }); }, [tab]);
  // 成长档案只在打开“成长”页时读取：设置窗口与桌宠窗口是两个 webview，
  // 每次切到该页都新建一个不缓存的读取器，并每 5 秒重读一次，跟上桌宠的写入。
  useEffect(() => {
    if (tab !== "growth") return;
    let disposed = false;
    const reader = createStateStore<GrowthState>({
      get: (key: string) => invoke<string | null>("state_get", { key }),
      set: (key: string, value: string) => invoke<void>("state_set", { key, value }),
    }, { key: "growth.state", schemaVersion: 1, normalize: normalizeGrowthState, createDefault: createInitialGrowthState });
    void reader.load().then(value => { if (!disposed) setGrowth(value); }).catch(() => { if (!disposed) setGrowth(createInitialGrowthState()); });
    const interval = window.setInterval(() => {
      void reader.reload().then(value => { if (!disposed) setGrowth(value); }).catch(() => { if (!disposed) setGrowth(createInitialGrowthState()); });
    }, 5000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [tab]);
  // 角色包清单：只在打开“角色包”页时读取一次；本窗口是唯一写入者，不做轮询。
  // 每次切回该页用 reload 重读，沿用 stateStore 既有的读取语义。
  useEffect(() => {
    if (tab !== "pack") return;
    let disposed = false;
    const store = ensurePackStore();
    void store.reload().then(value => { if (!disposed) { setPacks(value); setPackStoreIssue(store.health().fellBack); } }).catch(() => { if (!disposed) { setPacks(emptyPackList()); setPackStoreIssue(true); } });
    return () => { disposed = true; };
  }, [tab]);
  function ensurePackStore(): StateStore<PackList> {
    if (packStoreRef.current === null) {
      packStoreRef.current = createStateStore<PackList>({
        get: (key: string) => invoke<string | null>("state_get", { key }),
        set: (key: string, value: string) => invoke<void>("state_set", { key, value }),
      }, { key: "ui.characterPacks", schemaVersion: 1, normalize: normalizePackList, createDefault: emptyPackList });
    }
    return packStoreRef.current;
  }
  // 父组件负责读写 storage 与调用校验器：组件只拿文本，不直接 invoke。
  async function importPackText(text: string): Promise<{ ok: boolean; message: string }> {
    const store = ensurePackStore();
    let current: PackList;
    try { current = await store.load(); }
    catch { setPackStoreIssue(true); return { ok: false, message: packUiLines.importFailed }; }
    // 时钟回拨时也不能让新条目拿到比现有记录更旧的时间戳（否则会被当成“最旧”淘汰）。
    const newest = current.entries.reduce((max, entry) => Math.max(max, entry.checkedAtMs), 0);
    const imported = packEntryFromImport(text, Math.min(Number.MAX_SAFE_INTEGER, Math.max(Date.now(), newest + 1)));
    const merged = addPackEntry(current, imported.entry);
    // 写入前先把清单压到 state_set 能接受的体积，避免“写得进去、读不回来”。
    const fitted = fitPackList(merged);
    try { await store.save(fitted.list); }
    catch { setPackStoreIssue(true); return { ok: false, message: packUiLines.importFailed }; }
    setPacks(fitted.list);
    setPackStoreIssue(false);
    const notes: string[] = [];
    const droppedIssues = imported.dropped + fitted.truncated;
    if (fitted.evicted > 0) notes.push(packUiLines.evicted(fitted.evicted));
    if (droppedIssues > 0) notes.push(packUiLines.issuesTruncated(droppedIssues));
    const entry = imported.entry;
    const base = entry.status === "valid"
      ? packUiLines.importValid(entry.name, entry.version)
      : packUiLines.importInvalid(entry.issues.length + imported.dropped);
    return { ok: entry.status === "valid", message: `${base}${notes.join("")}` };
  }
  function removePack(id: string) {
    const store = ensurePackStore();
    const current = packs;
    // 移除只会更小，但仍过一次压缩：外部写库或预算口径变化时也不会写出超限清单。
    const next = fitPackList(removePackEntry(current, id));
    setPacks(next.list);
    // onRemove 是同步签名：保存失败就回滚界面并在页脚说明，避免静默丢记录。
    void store.save(next.list).then(() => setPackStoreIssue(false)).catch(() => {
      setFailed(true);
      setPackStoreIssue(true);
      setNotice(packUiLines.importFailed);
      void store.reload().then(value => setPacks(value)).catch(() => setPacks(current));
    });
  }
  /** 读不回来的清单只能整体重置：这是用户不必手删 SQLite 的恢复路径。 */
  function clearPackList() {
    const store = ensurePackStore();
    void store.reset().then(value => {
      setPacks(value);
      setPackStoreIssue(false);
      setFailed(false);
      setNotice(packUiLines.clearDone);
    }).catch(() => { setPackStoreIssue(true); setFailed(true); setNotice(packUiLines.importFailed); });
  }
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving.current) void getCurrentWindow().hide();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); form.current?.requestSubmit(); }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  function update<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    setDraft(current => ({ ...current, [key]: value })); setNotice(""); setFailed(false);
  }
  // WAI-ARIA tabs 键盘模型：方向键在分类间循环，Home / End 跳到首尾。
  // Enter / Space 不拦，交给原生 button 的点击行为；切换后焦点立刻落到新 tab。
  function onTabKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    const current = tabs.findIndex(item => item.id === tab);
    let next: number;
    switch (event.key) {
      case "ArrowRight": case "ArrowDown": next = (current + 1) % tabs.length; break;
      case "ArrowLeft": case "ArrowUp": next = (current - 1 + tabs.length) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setTab(tabs[next].id);
    tabRefs.current[next]?.focus();
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving.current || !saved || !dirty) return;
    if (validation) { setFailed(true); setNotice(validation); return; }
    saving.current = true; setBusy(true);
    try {
      const result = await invoke<{ settings: Settings; warning: string | null }>("save_settings", { settings: draft });
      setSaved(result.settings); setDraft(result.settings); setFailed(Boolean(result.warning));
      setNotice(result.warning ?? "已保存，小番茄准备好啦。");
    } catch (error) { setFailed(true); setNotice(typeof error === "string" ? error : "没有保存成功，请稍后重试。"); }
    finally { saving.current = false; setBusy(false); }
  }
  function numberField(key: NumberKey) {
    const field = numberFields[key];
    return <label className="duration-field" key={key}>
      <span>{field.label}</span>
      <span className="number-control"><input name={key} type="number" inputMode="numeric" min={field.min} max={field.max} step={1} required value={draft[key]} onFocus={e => e.target.select()} onChange={e => update(key, e.target.value === "" ? "" : Number(e.target.value))} /><span>{field.unit}</span></span>
      <small>{field.min}–{field.max} {field.unit}</small>
    </label>;
  }
  function timeField(key: TimeKey) {
    const field = timeFields[key];
    return <label className="time-field" key={key}>
      <span>{field.label}</span>
      <input name={key} type="time" value={minutesToTime(draft[key])} onChange={e => update(key, timeToMinutes(e.target.value))} />
    </label>;
  }
  function toggle(key: "alwaysOnTop" | "reducedMotion" | "launchOnStartup" | "reminderSound" | "idleNap" | "quietHours", title: string, detail: string) {
    return <label className="setting-row"><span><strong>{title}</strong><small>{detail}</small></span><input className="switch" type="checkbox" name={key} checked={draft[key]} onChange={e => update(key, e.target.checked)} /></label>;
  }
  return <main className="settings-app" data-theme={theme}>
    <header className="settings-header"><span className="brand-tomato" aria-hidden="true">●</span><div><h1>小番茄设置</h1><p>找到适合你的陪伴节奏。</p></div><span className="local-badge">本地保存</span></header>
    <form ref={form} className="settings-form" onSubmit={save}>
      <div className="settings-body">
        <nav className="settings-nav" role="tablist" aria-label="设置分类" onKeyDown={onTabKeyDown}>{tabs.map((item, index) => <button key={item.id} ref={element => { tabRefs.current[index] = element; }} type="button" role="tab" id={`${tabsId}-${item.id}`} aria-selected={tab === item.id} aria-controls={contentId} aria-current={tab === item.id ? "page" : undefined} tabIndex={tab === item.id ? 0 : -1} onClick={() => setTab(item.id)}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}</nav>
        <div ref={content} className="settings-content" id={contentId} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`}>
          {!saved && <div role="status" className="settings-loading">{failed ? <><p>{notice}</p><button type="button" onClick={() => void load()}>重新读取</button></> : "正在读取你的设置…"}</div>}
          <fieldset disabled={!saved || busy || backupBusy}>
            {tab === "characters" && <section aria-labelledby="characters-heading"><div className="section-heading"><span className="collection-label">MEET YOUR LITTLE FRIENDS</span><h2 id="characters-heading">今天，想和谁一起？</h2><p>{characters.length} 位小伙伴，同一份陪伴。选好后点击保存。</p></div><div className="collection-filter" aria-label="角色分类">{([{ id: "all", label: `全部 · ${characters.length}` }, { id: "original", label: `原创伙伴 · ${originalCount}` }, { id: "cartoon", label: `卡通伙伴 · ${cartoonCount}` }] as const).map(item => <button key={item.id} type="button" aria-pressed={collection === item.id} onClick={() => setCollection(item.id)}>{item.label}</button>)}</div><div className="character-grid" role="group" aria-label="选择桌宠角色">{characters.filter(item => collection === "all" || cartoonIds.includes(item.id) === (collection === "cartoon")).map(item => <button key={item.id} type="button" className="character-card" aria-pressed={draft.character === item.id} aria-label={item.name} onClick={() => update("character", item.id)}><span className="character-art reduce-motion" data-palette={item.id} style={paletteVars(item.id) as React.CSSProperties}><span className="tomato" data-character={item.id}><PetFeatures character={item.id} /></span></span><span className="character-name">{item.name}<span className="character-check" aria-hidden="true">{draft.character === item.id ? "✓" : "+"}</span></span><span className="character-subtitle">{item.subtitle}</span></button>)}</div><p className="character-hint">切换伙伴会保留你的计时与专注记录。</p></section>}
            {tab === "pack" && <CharacterPacks list={packs} storeIssue={packStoreIssue} onClear={clearPackList} onImportText={importPackText} onRemove={removePack} />}
            {tab === "timer" && <section aria-labelledby="timer-heading"><div className="section-heading"><h2 id="timer-heading">专注与休息</h2><p>认真做一件事，也留一点时间休息。</p></div><div className="settings-card duration-grid">{(["focusMinutes", "shortBreakMinutes", "longBreakMinutes", "roundsBeforeLongBreak"] as NumberKey[]).map(numberField)}</div><div className="setting-note"><span aria-hidden="true">↳</span><p>当前进行中或暂停的计时保持不变。<br />新的时长将在下一轮开始时使用。</p></div></section>}
            {tab === "reminder" && <section aria-labelledby="reminder-heading"><div className="section-heading"><h2 id="reminder-heading">提醒</h2><p>让提醒温柔一点，或更坚定一点。</p></div>
              <div className="settings-card">
                <label className="reminder-setting"><span><strong>提醒强度</strong><small>决定一条没处理的提醒还会追加几次，所有档位都能跳过或忽略。</small></span>
                  <select id="reminder-style" name="reminderStyle" value={draft.reminderStyle} onChange={e => update("reminderStyle", e.target.value as Settings["reminderStyle"])}>
                    <option value="gentle">温柔 · 再提醒 1 次</option>
                    <option value="standard">标准 · 再提醒 2 次</option>
                    <option value="strict">严格 · 再提醒 3 次</option>
                  </select>
                </label>
                {toggle("reminderSound", "提醒时播放提示音", "桌宠可见时播放一声轻柔的提示音；收起时使用系统通知的声音。")}
                {toggle("idleNap", "空闲时打盹", "5 分钟没有键盘或鼠标操作时，桌宠会闭上眼睛打个盹；一动就会醒来。")}
                {toggle("quietHours", "安静时段", "这段时间里不弹出提醒、不发通知，结束后再补上。")}
                <div className={`quiet-times ${draft.quietHours ? "" : "is-idle"}`}>
                  {timeField("quietStartMinutes")}
                  {timeField("quietEndMinutes")}
                </div>
              </div>
              <div className="setting-note"><span aria-hidden="true">↳</span><p>跨午夜也可以，例如 22:00 到 07:00。<br />安静时段结束后只补投最新的一条提醒。</p></div>
            </section>}
            {tab === "appearance" && <section aria-labelledby="appearance-heading"><div className="section-heading"><h2 id="appearance-heading">外观与陪伴</h2><p>安静一点，或靠近一点，都由你决定。</p></div>
              <div className="settings-card"><div className="size-setting"><label htmlFor="pet-size"><strong>桌宠大小</strong><span>{draft.petSize} px</span></label><input id="pet-size" name="petSize" type="range" min="80" max="240" step="10" value={draft.petSize} onChange={e => update("petSize", Number(e.target.value))} /><div className="range-labels"><span>小巧 · 80</span><span>默认 · 160</span><span>醒目 · 240</span></div><div className={`pet-preview ${draft.reducedMotion ? "reduce-motion" : ""}`} aria-label="桌宠大小预览"><div className="tomato" data-character={draft.character} style={{ zoom: Number(draft.petSize) / 240 }}><PetFeatures character={draft.character} /></div><small>大小预览 · 保存后应用到桌面</small></div></div>{toggle("alwaysOnTop", "始终置顶", "让小番茄留在其他普通窗口前面")}{toggle("reducedMotion", "减少动画", "停止呼吸、眨眼和叶片摆动；也遵循系统偏好")}</div>
              <div className="settings-card theme-setting"><label htmlFor="theme"><strong>界面主题</strong><small>预览会立即更新</small></label><select id="theme" name="theme" value={draft.theme} onChange={e => update("theme", e.target.value as Settings["theme"])}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></div>
            </section>}
            {tab === "stats" && <StatsPanel />}
            {tab === "growth" && <section aria-labelledby="growth-heading"><GrowthPanel view={growthView(growth)} headingId="growth-heading" /></section>}
            {tab === "data" && <BackupPanel onRestored={() => void load()} onBusyChange={setBackupBusy} />}
            {tab === "general" && <section aria-labelledby="general-heading"><div className="section-heading"><h2 id="general-heading">通用</h2><p>让小番茄融入你的日常。</p></div><div className="settings-card">{toggle("launchOnStartup", "开机启动", "登录 Windows 后自动打开小番茄")}</div><div className="privacy-card"><span aria-hidden="true">⌂</span><h3>只属于你的本地空间</h3><p>设置和专注记录保存在这台电脑。<br />无需登录，也不会上传你的记录。</p></div><AboutCard /></section>}
          </fieldset>
        </div>
      </div>
      <footer className="settings-footer"><div className={`save-status ${failed ? "is-error" : ""}`} role={failed ? "alert" : "status"}>{notice || (dirty ? validation || "有尚未保存的修改" : "按自己的节奏来就好。")}</div><div className="settings-footer-actions"><button className="restore-button" type="button" disabled={!saved || busy} onClick={() => { setDraft(defaultSettings); setNotice("已填入推荐设置，点击保存后生效。"); setFailed(false); }}>恢复推荐设置</button><span /><button className="cancel-button" type="button" disabled={busy} onClick={() => { if (saved) setDraft(saved); setNotice(""); void getCurrentWindow().hide(); }}>取消</button><button className="save-button" type="submit" disabled={!saved || busy || backupBusy || !dirty || Boolean(validation)}>{busy ? "正在保存…" : "保存设置"}</button></div></footer>
    </form>
  </main>;
}
