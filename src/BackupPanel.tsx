import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export type BackupEntry = {
  fileName: string;
  appVersion: string | null;
  schemaVersion: number | null;
  createdAtMs: number | null;
  createdAtLocal: string | null;
  sha256: string | null;
  source: string | null;
  note: string | null;
  sizeBytes: number;
  valid: boolean;
  problem: string | null;
};

type RestoreOutcome = { restoredFile: string; safetyBackup: string; schemaVersion: number };

function formatTime(entry: BackupEntry) {
  if (entry.createdAtLocal) return entry.createdAtLocal.replace("T", " ").slice(0, 16);
  if (entry.createdAtMs) return new Date(entry.createdAtMs).toLocaleString();
  return entry.fileName;
}
function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function displayPath(path: string) {
  return path.startsWith("\\\\?\\") ? path.slice(4) : path;
}
function sourceLabel(source: string | null) {
  switch (source) {
    case "auto": return "自动备份";
    case "manual": return "手动导出";
    case "before-restore": return "恢复前";
    default: return source ?? "未知来源";
  }
}

export default function BackupPanel({ onRestored, onBusyChange }: { onRestored?: () => void; onBusyChange?: (busy: boolean) => void }) {
  const [backups, setBackups] = useState<BackupEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileOperation, setFileOperation] = useState<"export" | "import" | null>(null);
  const fileBusy = fileOperation !== null;
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<BackupEntry | null>(null);
  const [targetExternal, setTargetExternal] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const dialog = useRef<HTMLDivElement>(null);

  async function load() {
    try {
      setBackups(await invoke<BackupEntry[]>("list_backups"));
      setFailed(false);
    } catch (error) {
      setFailed(true);
      setNotice(typeof error === "string" ? error : "暂时无法读取备份列表。");
      setBackups([]);
    }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => { onBusyChange?.(busy || fileBusy); }, [busy, fileBusy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  useEffect(() => {
    if (target) dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [target, step]);
  useEffect(() => {
    if (!target) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!busy) setTarget(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [target, busy]);

  async function exportBackup() {
    if (fileBusy || busy) return;
    setFileOperation("export");
    setNotice("");
    try {
      const path = await invoke<string | null>("export_backup");
      if (path) {
        setNotice(`已导出到 ${path}`);
        setFailed(false);
      }
    } catch (error) {
      setFailed(true);
      setNotice(typeof error === "string" ? error : "导出没有成功，请稍后重试。");
    } finally {
      setFileOperation(null);
    }
  }

  async function chooseExternalRestore() {
    if (fileBusy || busy) return;
    setFileOperation("import");
    setNotice("");
    try {
      const entry = await invoke<BackupEntry | null>("inspect_external_backup");
      if (entry) {
        setTarget(entry);
        setTargetExternal(true);
        setStep(1);
        setFailed(false);
      }
    } catch (error) {
      setFailed(true);
      setNotice(typeof error === "string" ? error : "这个备份无法读取，请选择小番茄导出的文件。");
    } finally {
      setFileOperation(null);
    }
  }

  function beginRestore(entry: BackupEntry) {
    if (!entry.valid || busy || fileBusy) return;
    setTarget(entry);
    setTargetExternal(false);
    setStep(1);
    setNotice("");
    setFailed(false);
  }
  function closeRestore() {
    if (busy) return;
    setTarget(null);
  }
  async function confirmRestore() {
    if (!target || busy) return;
    setBusy(true);
    try {
      const outcome = targetExternal
        ? await invoke<RestoreOutcome>("restore_external_backup", { path: target.fileName })
        : await invoke<RestoreOutcome>("restore_backup", { fileName: target.fileName });
      setNotice(`已恢复到 ${formatTime(target)}。恢复前的数据已备份为 ${outcome.safetyBackup}。`);
      setFailed(false);
      setTarget(null);
      await load();
      onRestored?.();
    } catch (error) {
      setFailed(true);
      setNotice(typeof error === "string" ? error : "恢复没有成功，请稍后重试。");
      setTarget(null);
    } finally {
      setBusy(false);
    }
  }

  return <section aria-labelledby="backup-heading">
    <div className="section-heading"><h2 id="backup-heading">数据与备份</h2><p>数据只保存在这台电脑。每天会自动备份一份，最多保留 7 份。</p></div>
    <div className="settings-card backup-actions">
      <span><strong>手动导出</strong><small>选择一个位置，保存一份可以带走的 SQLite 备份，旁边会附上 JSON 清单。</small></span>
      <button type="button" className="backup-export" disabled={fileBusy || busy} onClick={() => void exportBackup()}>{fileOperation === "export" ? "正在导出…" : "导出备份…"}</button>
    </div>
    <div className="settings-card backup-actions">
      <span><strong>从文件恢复</strong><small>选择任意位置的小番茄 .sqlite3 备份；同名 JSON 清单必须放在一起，恢复前仍需两步确认。</small></span>
      <button type="button" className="backup-import" disabled={fileBusy || busy} onClick={() => void chooseExternalRestore()}>{fileOperation === "import" ? "正在校验…" : "从文件恢复…"}</button>
    </div>
    <div className="settings-card">
      <div className="backup-list-heading"><strong>备份列表</strong><button type="button" className="backup-refresh" disabled={busy || fileBusy} onClick={() => void load()}>刷新</button></div>
      {backups === null && <p className="backup-empty">正在读取备份…</p>}
      {backups !== null && backups.length === 0 && <p className="backup-empty">还没有备份。保存一次设置或完成一轮专注后会自动创建。</p>}
      {backups !== null && backups.length > 0 && <ul className="backup-list">
        {backups.map(entry => <li key={entry.fileName} className={entry.valid ? "" : "is-invalid"}>
          <div className="backup-info">
            <strong>{formatTime(entry)}</strong>
            <span>{sourceLabel(entry.source)} · {formatSize(entry.sizeBytes)} · v{entry.appVersion ?? "?"} / schema {entry.schemaVersion ?? "?"}</span>
            {entry.note && <small>{entry.note}</small>}
            {!entry.valid && <small className="backup-problem">不可恢复：{entry.problem}</small>}
          </div>
          <button type="button" className="backup-restore" disabled={!entry.valid || busy || fileBusy} onClick={() => beginRestore(entry)}>恢复</button>
        </li>)}
      </ul>}
    </div>
    <div className={`setting-note backup-status ${failed ? "is-error" : ""}`} role={failed ? "alert" : "status"}><span aria-hidden="true">↳</span><p>{notice || "恢复前会先自动备份当前数据；如果恢复失败，会自动回滚。"}</p></div>
    {target && <div className="backup-modal-backdrop" role="presentation">
      <div ref={dialog} className="backup-modal" role="dialog" aria-modal="true" aria-labelledby="restore-title" onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeRestore(); }
      }}>
        {step === 1 ? <>
          <h3 id="restore-title">恢复这个备份？</h3>
          <dl className="backup-summary">
            <dt>时间</dt><dd>{formatTime(target)}</dd>
            <dt>版本</dt><dd>小番茄 {target.appVersion ?? "?"} · schema {target.schemaVersion ?? "?"}</dd>
            <dt>来源</dt><dd>{sourceLabel(target.source)}</dd>
            <dt>说明</dt><dd>{target.note || "无"}</dd>
            {targetExternal && <><dt>文件</dt><dd>{displayPath(target.fileName)}</dd></>}
            <dt>校验</dt><dd>SHA-256 已通过</dd>
          </dl>
          <p>恢复后，当前的计时、设置和提醒会变成这份备份里的内容。</p>
          <div className="backup-modal-actions"><button type="button" disabled={busy} onClick={closeRestore}>取消</button><button type="button" onClick={() => setStep(2)}>继续</button></div>
        </> : <>
          <h3 id="restore-title">最后确认</h3>
          <p>当前数据会先自动备份一份，然后恢复到 {formatTime(target)} 的备份。恢复失败会自动回滚。</p>
          <div className="backup-modal-actions"><button type="button" disabled={busy} onClick={() => setStep(1)}>返回</button><button type="button" className="danger" disabled={busy} onClick={() => void confirmRestore()}>{busy ? "正在恢复…" : "确认恢复"}</button></div>
        </>}
      </div>
    </div>}
  </section>;
}
