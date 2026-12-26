import { useState } from "react";
import { packUiLines } from "./lines";
import { PACK_LIST_LIMIT, summarizePackList, type PackList } from "./packStore";

/**
 * 设置窗口“角色包”页的展示组件：只展示已校验清单，导入与移除都由父组件处理。
 *
 * 本组件不 import Tauri、不调用 invoke、不联网、不加载或渲染任何外部角色：
 * 文件只通过 `FileReader` 读成文本，再交给父组件的 `onImportText`。所有用户可见
 * 文案都来自 `lines.ts` 的 `packUiLines`。
 */

/** manifest 文本的读取上限：v1 最多 48 个 asset 的 JSON，256 KB 已足够宽裕。 */
const MAX_MANIFEST_BYTES = 262_144;

type ImportOutcome = { ok: boolean; message: string };

type CharacterPacksProps = {
  list: PackList;
  /** 清单存档读不回来：显示恢复提示与清空入口。 */
  storeIssue: boolean;
  onClear(): void;
  onImportText(text: string): Promise<{ ok: boolean; message: string }>;
  onRemove(id: string): void;
};

function formatCheckedAt(checkedAtMs: number): string {
  const date = new Date(checkedAtMs);
  if (Number.isNaN(date.getTime())) return packUiLines.unknownTime;
  return date.toLocaleString();
}

export default function CharacterPacks({ list, storeIssue, onClear, onImportText, onRemove }: CharacterPacksProps) {
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<ImportOutcome | null>(null);
  const counts = summarizePackList(list);

  function beginImport(file: File) {
    if (file.size > MAX_MANIFEST_BYTES) {
      setResult({ ok: false, message: packUiLines.tooLarge });
      return;
    }
    setReading(true);
    setResult(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      void onImportText(text)
        .then(outcome => setResult(outcome))
        // 父组件已经处理校验与存储错误；这里的兜底只覆盖意外抛错。
        .catch(() => setResult({ ok: false, message: packUiLines.readFailed }))
        .finally(() => setReading(false));
    };
    reader.onerror = () => {
      setReading(false);
      setResult({ ok: false, message: packUiLines.readFailed });
    };
    reader.readAsText(file);
  }

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0] ?? null;
    // 清空选择值：取消选择或稍后再选同一个文件都不能被浏览器当成“没有变化”。
    input.value = "";
    if (file) beginImport(file);
  }

  return <section aria-labelledby="packs-heading">
    <div className="section-heading">
      <h2 id="packs-heading">{packUiLines.title}</h2>
      <p>{packUiLines.subtitle}</p>
    </div>
    <div className="settings-card pack-disclaimer"><p>{packUiLines.disclaimer}</p><small className="pack-limit">{packUiLines.listLimit(PACK_LIST_LIMIT)}</small></div>
    {storeIssue && <div className="settings-card pack-recover" role="alert">
      <p role="alert">{packUiLines.storeCorrupt}</p>
      <button type="button" onClick={onClear}>{packUiLines.clearList}</button>
    </div>}
    {counts.total > 0 && <p className="pack-summary" role="status">{packUiLines.summary(counts.total, counts.valid, counts.invalid)}</p>}
    <div className="settings-card pack-import">
      <span>
        <strong>{packUiLines.importTitle}</strong>
        <small>{packUiLines.importHint}</small>
      </span>
      <input
        className="pack-file-input"
        type="file"
        accept="application/json,.json"
        aria-label={packUiLines.importButton}
        disabled={reading}
        onChange={onFileChange}
      />
    </div>
    {reading && <p className="pack-status" role="status">{packUiLines.importing}</p>}
    {!reading && result && <p className={`pack-status ${result.ok ? "is-ok" : "is-error"}`} role={result.ok ? "status" : "alert"}>{result.message}</p>}
    {list.entries.length === 0
      ? <p className="pack-empty">{packUiLines.empty}</p>
      : <ul className="pack-list" role="list">
        {list.entries.map(entry => <li key={entry.id} className={`pack-entry ${entry.status === "valid" ? "is-valid" : "is-invalid"}`}>
          <div className="pack-entry-head">
            <strong>{entry.name}</strong>
            <span className="pack-badge">{packUiLines.status[entry.status]}</span>
            <button type="button" className="pack-remove" disabled={reading} aria-label={packUiLines.removeAria(entry.name)} onClick={() => onRemove(entry.id)}>{packUiLines.remove}</button>
          </div>
          <dl className="pack-meta">
            <dt>{packUiLines.labels.version}</dt><dd>{entry.version}</dd>
            <dt>{packUiLines.labels.author}</dt><dd>{entry.author}</dd>
            <dt>{packUiLines.labels.license}</dt><dd>{entry.license}</dd>
            <dt>{packUiLines.labels.checkedAt}</dt><dd>{formatCheckedAt(entry.checkedAtMs)}</dd>
          </dl>
          {entry.issues.length > 0 && <div className="pack-issues">
            <strong className="pack-issues-label">{packUiLines.issues.label}</strong>
            <ul role="list" className="pack-issue-list">
              {entry.issues.map((issue, index) => <li key={`${entry.id}-issue-${index}`}>
                <span className="pack-issue-code">{packUiLines.issues.prefix(index + 1, issue.code)}</span>
                {issue.message}
              </li>)}
            </ul>
          </div>}
        </li>)}
      </ul>}
  </section>;
}
