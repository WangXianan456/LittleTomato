/**
 * 已校验角色包的本地清单：结构、规范化与纯函数增删。
 *
 * 清单只记录“某份 manifest 文本在某次校验后得到的结果”，不读取文件、不解压容器、
 * 不加载或渲染角色，也不联网。本模块不读时钟、不取随机数、不访问 DOM / Tauri /
 * 文件系统：`checkedAtMs` 由调用方传入，因此同样的输入永远得到同样的输出。
 *
 * 规范化策略：存档里任何结构问题都让 `normalizePackList` 返回 null（由
 * `stateStore` 退回默认清单，并拒绝用默认值覆盖真实存档），而不是悄悄丢掉坏条目；
 * 条目数量超过上限时只保留最新的 `PACK_LIST_LIMIT` 条，同一 id 只保留最新的一条。
 * 所有函数都不修改入参，也不在返回值里保留入参对象的引用。
 */

export type PackIssue = { code: string; message: string };

export type PackEntry = {
  id: string;
  name: string;
  version: string;
  author: string;
  license: string;
  /** 校验时间，由调用方传入；本模块不读时钟。 */
  checkedAtMs: number;
  /** 校验问题；空数组表示通过。 */
  issues: PackIssue[];
  status: "valid" | "invalid";
};

export type PackList = { schemaVersion: 1; entries: PackEntry[] };

/** 清单最多保留的条目数：最近校验的排在最前面。 */
export const PACK_LIST_LIMIT = 20;

/** 存档里的文本上限：只防御明显被写坏的存档，正常 manifest 远小于这些值。 */
const MAX_ID_LENGTH = 200;
const MAX_TEXT_LENGTH = 200;
const MAX_ISSUE_CODE_LENGTH = 100;
const MAX_ISSUE_MESSAGE_LENGTH = 4000;

/** 单条记录最多保留的问题条数与单条问题正文写入上限（写入时就夹取，读回时也容忍）。 */
export const PACK_ISSUE_LIMIT = 40;
export const PACK_ISSUE_MESSAGE_LIMIT = 800;
/** 清单信封的 **UTF-8 字节**上限：Rust 侧 `state_set` 的硬上限是 256 KiB，这里按 200 KiB 留出余量。 */
export const PACK_LIST_MAX_BYTES = 204_800;

/** 新建空清单；每次调用都返回独立对象，可直接作为 store 的默认值。 */
export function emptyPackList(): PackList {
  return { schemaVersion: 1, entries: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function normalizeIssue(value: unknown): PackIssue | null {
  if (!isRecord(value)) return null;
  const code = value.code;
  const message = value.message;
  if (!isNonEmptyText(code, MAX_ISSUE_CODE_LENGTH)) return null;
  if (typeof message !== "string" || message.trim().length === 0) return null;
  // 过长的正文只夹取不判死：否则一份写坏的历史存档会让整个清单变成“读不回来”。
  return { code, message: message.slice(0, MAX_ISSUE_MESSAGE_LENGTH) };
}

/**
 * 读回一条清单记录；任何字段缺失、类型不符或“状态与问题列表自相矛盾”都返回 null。
 * 返回值是重新构造的对象，未声明的字段不会被带进清单。
 */
function normalizeEntry(value: unknown): PackEntry | null {
  if (!isRecord(value)) return null;
  const { id, name, version, author, license, checkedAtMs, issues, status } = value;
  if (!isNonEmptyText(id, MAX_ID_LENGTH)) return null;
  if (!isNonEmptyText(name, MAX_TEXT_LENGTH)) return null;
  if (!isNonEmptyText(version, MAX_TEXT_LENGTH)) return null;
  if (!isNonEmptyText(author, MAX_TEXT_LENGTH)) return null;
  if (!isNonEmptyText(license, MAX_TEXT_LENGTH)) return null;
  if (typeof checkedAtMs !== "number" || !Number.isSafeInteger(checkedAtMs) || checkedAtMs < 0) return null;
  if (!Array.isArray(issues)) return null;
  const normalizedIssues: PackIssue[] = [];
  for (const issue of issues) {
    const normalized = normalizeIssue(issue);
    if (normalized === null) return null;
    normalizedIssues.push(normalized);
    if (normalizedIssues.length >= PACK_ISSUE_LIMIT) break;
  }
  if (status !== "valid" && status !== "invalid") return null;
  // 通过与“零问题”必须一致：valid 不能带问题，invalid 必须至少有一条问题。
  if (status === "valid" ? normalizedIssues.length !== 0 : normalizedIssues.length === 0) return null;
  return { id, name, version, author, license, checkedAtMs, issues: normalizedIssues, status };
}

/** 按校验时间倒序；JS 的 sort 自 ES2019 起稳定，同一时刻保留原有先后。 */
function sortByCheckedAt(entries: PackEntry[]): PackEntry[] {
  return [...entries].sort((left, right) => right.checkedAtMs - left.checkedAtMs);
}

/**
 * 规范化存档里的清单。成功时返回新的清单对象（最多 `PACK_LIST_LIMIT` 条，同 id
 * 只保留最新一条）；结构损坏时返回 null，让 store 退回默认值而不是丢弃部分条目。
 */
export function normalizePackList(value: unknown): PackList | null {
  if (!isRecord(value)) return null;
  if (value.schemaVersion !== 1) return null;
  if (!Array.isArray(value.entries)) return null;
  const entries: PackEntry[] = [];
  for (const raw of value.entries) {
    const entry = normalizeEntry(raw);
    if (entry === null) return null;
    entries.push(entry);
  }
  const ordered: PackEntry[] = [];
  const seen = new Set<string>();
  for (const entry of sortByCheckedAt(entries)) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    ordered.push(entry);
  }
  return { schemaVersion: 1, entries: ordered.slice(0, PACK_LIST_LIMIT) };
}

/** 加入一条记录：同 id 覆盖旧记录，超出上限时丢掉最旧的，不修改入参。 */
export function addPackEntry(list: PackList, entry: PackEntry): PackList {
  const copy: PackEntry = {
    id: entry.id,
    name: entry.name,
    version: entry.version,
    author: entry.author,
    license: entry.license,
    checkedAtMs: entry.checkedAtMs,
    issues: entry.issues.map(issue => ({ code: issue.code, message: issue.message })),
    status: entry.status,
  };
  const rest = list.entries.filter(item => item.id !== entry.id);
  return { schemaVersion: 1, entries: sortByCheckedAt([copy, ...rest]).slice(0, PACK_LIST_LIMIT) };
}

/** 移除一条记录；没有匹配的 id 时返回等价的新清单。不修改入参。 */
export function removePackEntry(list: PackList, id: string): PackList {
  return { schemaVersion: 1, entries: list.entries.filter(item => item.id !== id) };
}

/** 汇总清单里的通过 / 未通过数量，供页面顶部显示。 */
export function summarizePackList(list: PackList): { total: number; valid: number; invalid: number } {
  let valid = 0;
  for (const entry of list.entries) {
    if (entry.status === "valid") valid += 1;
  }
  return { total: list.entries.length, valid, invalid: list.entries.length - valid };
}

/** 写入前夹取问题列表：最多保留 `PACK_ISSUE_LIMIT` 条，每条正文裁剪到上限。 */
export function clampIssues(issues: readonly PackIssue[]): { issues: PackIssue[]; dropped: number } {
  const kept = issues.slice(0, PACK_ISSUE_LIMIT).map(issue => ({
    code: String(issue.code).slice(0, MAX_ISSUE_CODE_LENGTH) || "ISSUE",
    message: String(issue.message).slice(0, PACK_ISSUE_MESSAGE_LIMIT) || "—",
  }));
  return { issues: kept, dropped: Math.max(0, issues.length - kept.length) };
}

/**
 * 把清单压缩到可以写进 `state_set` 的体积：先淘汰最旧的条目，仍超限时再截短
 * 最旧条目的问题列表。返回新清单以及被淘汰 / 被截短的条数，供界面提示。
 */
export function fitPackList(list: PackList, maxBytes: number = PACK_LIST_MAX_BYTES): { list: PackList; evicted: number; truncated: number } {
  const limit = Number.isSafeInteger(maxBytes) && maxBytes > 0 ? maxBytes : PACK_LIST_MAX_BYTES;
  let entries: PackEntry[] = list.entries.map(entry => ({ ...entry, issues: entry.issues.map(issue => ({ ...issue })) }));
  let evicted = 0;
  let truncated = 0;
  // `state_set` 卡的是 UTF-8 字节，不是 UTF-16 码元：中文问题正文按 length 算会低估 2–3 倍。
  const encoder = new TextEncoder();
  const size = () => encoder.encode(JSON.stringify({ schemaVersion: 1, value: { schemaVersion: 1, entries } })).length;
  while (size() > limit) {
    // 空清单仍然超限（只可能出现在调用方传入极小预算时）：无法再压缩，直接返回空清单。
    if (entries.length === 0) break;
    if (entries.length > 1) {
      entries = entries.slice(0, -1); // 已按时间倒序：末尾是最旧的
      evicted += 1;
      continue;
    }
    if (entries.length === 1 && entries[0].issues.length > 1) {
      const entry = entries[0];
      const keep = Math.max(1, Math.floor(entry.issues.length / 2));
      entries = [{ ...entry, issues: entry.issues.slice(0, keep) }];
      truncated += entry.issues.length - keep;
      continue;
    }
    if (entries.length === 1 && entries[0].issues.length === 1) {
      const issue = entries[0].issues[0];
      const shortened = issue.message.slice(0, 120);
      // 已经短到不能再短：宁可丢掉这条记录，也不能在循环里空转。
      if (shortened === issue.message) {
        entries = [];
        evicted += 1;
        continue;
      }
      entries = [{ ...entries[0], issues: [{ code: issue.code, message: shortened }] }];
      truncated += 1;
      continue;
    }
    // 已经没有可压缩的内容：保留空清单，避免写出读不回的数据。
    entries = [];
    evicted += 1;
  }
  return { list: { schemaVersion: 1, entries }, evicted, truncated };
}
