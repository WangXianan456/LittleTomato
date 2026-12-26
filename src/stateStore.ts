/**
 * W2-07 可注入的 JSON 状态持久化封装。
 *
 * 只负责四件事：读一次、校验外层 schemaVersion、安全回退默认值、按信封写回。
 * 不 import Tauri，也不读系统时钟 / DOM / 文件系统；传输层由调用方注入（例如把
 * 现有 `state_get` / `state_set` 命令包一层），因此可以在 Node 测试里用假 transport
 * 完整验证。
 *
 * 行为约定：
 * - `load()` 第一次调用 `transport.get(spec.key)`，之后只使用内存缓存；同一时刻
 *   多个并发 `load()` 只读取一次。
 * - 读到的文本必须是 JSON 对象 `{ schemaVersion, value }`，`schemaVersion` 与
 *   spec 完全相等且 `normalize(value)` 返回非 null 才认可；版本不符、JSON 解析失败、
 *   结构不符、normalize 返回 null、normalize 抛错、transport 读取失败，一律回退
 *   `createDefault()` 且不抛异常（启动阶段不能因为存档问题崩溃）。
 * - `save(value)` 写入 `{ schemaVersion: spec.schemaVersion, value }`；序列化失败或
 *   `transport.set` 失败时错误原样向上抛（由界面决定提示），失败不会污染内存缓存。
 * - 读失败（含版本不符、存档损坏、transport 抛错）时 `health()` 会报告 `fellBack: true`，
 *   此后 `save()` 拒绝写入，避免用默认值覆盖真实存档；`reload()` 清空缓存重新读取，
 *   读取成功后恢复可写。
 * - `reset()` 创建默认值、持久化并返回默认值；持久化失败同样向上抛。
 * - 版本不符的旧存档不会被自动改写：本模块不做迁移，也不在 load 时回写。
 * - spec / transport 明显不合法（不是对象、缺函数、key 为空、schemaVersion 非法）时，
 *   `createStateStore` 立即抛 TypeError。那是接线错误，不是运行期数据问题。
 */

export type StateTransport = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
};

export type StateSpec<T> = {
  /** 持久化键；由调用方与后端命令共同约定。 */
  key: string;
  /** 外层信封版本；与存档里的 schemaVersion 严格相等才认可。 */
  schemaVersion: number;
  /** 校验并规范化已解析的 value；返回 null 表示不可用。 */
  normalize(value: unknown): T | null;
  /** 全新 / 损坏存档的回退值；每次调用应返回独立对象。 */
  createDefault(): T;
};

export type StateStore<T> = {
  load(): Promise<T>;
  save(value: T): Promise<void>;
  reset(): Promise<T>;
  /** 丢掉内存缓存并重新读取一次（例如备份恢复后需要换库重读）。 */
  reload(): Promise<T>;
  /** 上一次读取是否成功；`fellBack` 为 true 时 save 会拒绝写入。 */
  health(): { loaded: boolean; fellBack: boolean };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertTransport(transport: StateTransport): void {
  if (typeof transport !== "object" || transport === null) {
    throw new TypeError("stateStore: transport must be an object");
  }
  if (typeof transport.get !== "function") {
    throw new TypeError("stateStore: transport.get must be a function");
  }
  if (typeof transport.set !== "function") {
    throw new TypeError("stateStore: transport.set must be a function");
  }
}

function assertSpec<T>(spec: StateSpec<T>): void {
  if (typeof spec !== "object" || spec === null) {
    throw new TypeError("stateStore: spec must be an object");
  }
  if (typeof spec.key !== "string" || spec.key.length === 0) {
    throw new TypeError("stateStore: spec.key must be a non-empty string");
  }
  if (typeof spec.schemaVersion !== "number" || !Number.isSafeInteger(spec.schemaVersion) || spec.schemaVersion < 0) {
    throw new TypeError("stateStore: spec.schemaVersion must be a non-negative safe integer");
  }
  if (typeof spec.normalize !== "function") {
    throw new TypeError("stateStore: spec.normalize must be a function");
  }
  if (typeof spec.createDefault !== "function") {
    throw new TypeError("stateStore: spec.createDefault must be a function");
  }
}

/**
 * 创建状态存储。load / save / reset 都是异步的，但不读时钟、不产生额外副作用：
 * 只有 transport 的 get/set 调用会离开本模块。
 */
export function createStateStore<T>(transport: StateTransport, spec: StateSpec<T>): StateStore<T> {
  assertTransport(transport);
  assertSpec(spec);

  // 捕获创建时的配置，避免调用方后续修改 spec 影响已创建实例的行为。
  const key = spec.key;
  const schemaVersion = spec.schemaVersion;
  const normalize = spec.normalize;
  const createDefault = spec.createDefault;

  let hasCached = false;
  let cached: T | undefined;
  let pending: Promise<T> | null = null;
  let fellBack = false;
  /** `reload()` 自增：旧的在飞读取完成后若发现代际已变，直接丢弃并重新读取。 */
  let generation = 0;
  /** 保存序号：并发保存时只有最后一次写入可以决定缓存，避免旧写把新值覆盖回内存。 */
  let saveSequence = 0;

  /** 读取 + 校验一次；任何数据/传输问题都安全回退默认值，绝不抛异常。 */
  async function readOnce(): Promise<{ value: T; fellBack: boolean }> {
    let raw: string | null = null;
    try {
      raw = await transport.get(key);
    } catch {
      return { value: createDefault(), fellBack: true };
    }
    if (typeof raw !== "string") {
      // 没有存过档（null）不算失败；只有“本应是字符串却没有”才算异常。
      return { value: createDefault(), fellBack: raw !== null };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { value: createDefault(), fellBack: true };
    }
    if (!isRecord(parsed) || parsed.schemaVersion !== schemaVersion) return { value: createDefault(), fellBack: true };

    try {
      const value = normalize(parsed.value);
      return value === null ? { value: createDefault(), fellBack: true } : { value, fellBack: false };
    } catch {
      return { value: createDefault(), fellBack: true };
    }
  }

  function load(): Promise<T> {
    if (hasCached) return Promise.resolve(cached as T);
    if (pending !== null) return pending;
    const requestGeneration = generation;
    pending = readOnce().then(
      (result) => {
        if (requestGeneration !== generation) {
          // 读的过程中发生了 reload（例如备份恢复换库）：这份结果已经过期。
          pending = null;
          return load();
        }
        cached = result.value;
        fellBack = result.fellBack;
        hasCached = true;
        pending = null;
        return result.value;
      },
      (error: unknown) => {
        pending = null;
        throw error;
      },
    );
    return pending;
  }

  async function save(value: T): Promise<void> {
    if (!hasCached) {
      throw new Error("stateStore: cannot save before the first successful load");
    }
    if (fellBack) {
      throw new Error("stateStore: refusing to overwrite a store whose load fell back to defaults");
    }
    // 序列化在写之前完成：不可序列化的值不会产生任何写入。
    const serialized = JSON.stringify({ schemaVersion, value });
    const sequence = saveSequence + 1;
    saveSequence = sequence;
    await transport.set(key, serialized);
    if (sequence === saveSequence) cached = value;
  }

  async function reset(): Promise<T> {
    const value = createDefault();
    // 显式重置是唯一允许覆盖“读失败”状态的路径。
    fellBack = false;
    hasCached = true;
    pending = null;
    await save(value);
    return value;
  }

  function reload(): Promise<T> {
    generation += 1;
    hasCached = false;
    cached = undefined;
    pending = null;
    fellBack = false;
    return load();
  }

  function health() {
    return { loaded: hasCached, fellBack };
  }

  return { load, save, reset, reload, health };
}
