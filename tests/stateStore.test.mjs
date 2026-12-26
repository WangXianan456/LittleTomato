import test from "node:test";
import assert from "node:assert/strict";
import { createStateStore } from "../src/stateStore.ts";

/** Fake transport: records calls and lets each test inject errors or canned payloads. */
function fakeTransport(options = {}) {
  const calls = { get: [], set: [] };
  return {
    calls,
    async get(key) {
      calls.get.push(key);
      if (options.get) return options.get(key, calls.get.length);
      return options.initial ?? null;
    },
    async set(key, value) {
      calls.set.push({ key, value });
      if (options.set) return options.set(key, value, calls.set.length);
      return undefined;
    },
  };
}

function makeSpec(overrides = {}) {
  const calls = { normalize: 0, createDefault: 0 };
  const spec = {
    key: "growth",
    schemaVersion: 3,
    normalize(value) {
      calls.normalize += 1;
      if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
      if (typeof value.growth !== "number" || !Number.isInteger(value.growth) || value.growth < 0) return null;
      if (value.seen !== undefined && !Array.isArray(value.seen)) return null;
      return { growth: value.growth, seen: Array.isArray(value.seen) ? value.seen.map(item => String(item)) : [] };
    },
    createDefault() {
      calls.createDefault += 1;
      return { growth: 0, seen: [] };
    },
    ...overrides,
  };
  return { spec, calls };
}

const DEFAULT_VALUE = { growth: 0, seen: [] };

function envelope(value, schemaVersion = 3) {
  return JSON.stringify({ schemaVersion, value });
}

test("a missing record falls back to the default without writing", async () => {
  const transport = fakeTransport();
  const { spec, calls } = makeSpec();
  const store = createStateStore(transport, spec);

  const value = await store.load();

  assert.deepEqual(value, DEFAULT_VALUE);
  assert.equal(calls.createDefault, 1);
  assert.equal(calls.normalize, 0);
  assert.deepEqual(transport.calls.get, ["growth"]);
  assert.equal(transport.calls.set.length, 0);
});

test("a valid record is normalized and used instead of the default", async () => {
  const transport = fakeTransport({ initial: envelope({ growth: 7, seen: ["a", 2] }) });
  const { spec, calls } = makeSpec();
  const store = createStateStore(transport, spec);

  const value = await store.load();

  assert.deepEqual(value, { growth: 7, seen: ["a", "2"] });
  assert.equal(calls.normalize, 1);
  assert.equal(calls.createDefault, 0);
  assert.equal(transport.calls.set.length, 0);
});

test("version mismatches, malformed payloads and rejected values fall back silently", async () => {
  const badPayloads = [
    envelope({ growth: 4 }, 2),
    envelope({ growth: 4 }, "3"),
    envelope({ growth: 4 }, 3.5),
    "not json",
    "",
    "null",
    "[]",
    "42",
    '"text"',
    '{"value":{"growth":4}}',
    '{"schemaVersion":3}',
    envelope({ growth: -1 }),
    envelope({ growth: 4, seen: "not-an-array" }),
    "{}",
  ];

  for (const raw of badPayloads) {
    const transport = fakeTransport({ initial: raw });
    const { spec, calls } = makeSpec();
    const store = createStateStore(transport, spec);

    // Data problems must never reject; the store falls back and stays usable.
    const value = await store.load();
    assert.deepEqual(value, DEFAULT_VALUE, `payload should fall back: ${raw}`);
    assert.equal(calls.createDefault, 1);
    assert.equal(transport.calls.set.length, 0, "load must not repair or rewrite storage");
    assert.equal(transport.calls.get.length, 1);
  }
});

test("a throwing normalize function falls back to the default", async () => {
  const transport = fakeTransport({ initial: envelope({ growth: 4, seen: [] }) });
  const { spec } = makeSpec({ normalize() { throw new Error("normalize exploded"); } });
  const store = createStateStore(transport, spec);

  const value = await store.load();

  assert.deepEqual(value, DEFAULT_VALUE);
  assert.equal(transport.calls.get.length, 1);
});

test("load reads the transport once and caches the same reference", async () => {
  const transport = fakeTransport({ initial: envelope({ growth: 9, seen: ["one"] }) });
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  const first = await store.load();
  const second = await store.load();

  assert.equal(transport.calls.get.length, 1);
  assert.equal(first, second);
  assert.deepEqual(first, { growth: 9, seen: ["one"] });
});

test("concurrent loads share a single transport read", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const transport = fakeTransport({ get: async () => { await gate; return null; } });
  const { spec, calls } = makeSpec();
  const store = createStateStore(transport, spec);

  const first = store.load();
  const second = store.load();
  assert.equal(first, second);
  release();
  const [a, b] = await Promise.all([first, second]);

  assert.equal(transport.calls.get.length, 1);
  assert.equal(a, b);
  assert.deepEqual(a, DEFAULT_VALUE);
  assert.equal(calls.createDefault, 1);
});

test("a failing transport read is swallowed and the fallback is cached", async () => {
  const transport = fakeTransport({ get: async () => { throw new Error("state_get unavailable"); } });
  const { spec, calls } = makeSpec();
  const store = createStateStore(transport, spec);

  const value = await store.load();
  assert.deepEqual(value, DEFAULT_VALUE);
  assert.equal(transport.calls.get.length, 1);

  const again = await store.load();
  assert.equal(transport.calls.get.length, 1);
  assert.equal(value, again);
  assert.equal(calls.createDefault, 1);
});

test("a non-string transport value falls back to the default", async () => {
  for (const raw of [42, {}, undefined]) {
    const transport = fakeTransport({ get: async () => raw });
    const { spec } = makeSpec();
    const store = createStateStore(transport, spec);

    const value = await store.load();
    assert.deepEqual(value, DEFAULT_VALUE);
  }
});

test("save writes the versioned envelope and updates the cache", async () => {
  const transport = fakeTransport();
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);
  const value = { growth: 12, seen: ["x"] };

  // 写入必须先有一次成功读取：读失败（回退默认值）时 save 会拒绝覆盖真实存档。
  await store.load();
  await store.save(value);

  assert.equal(transport.calls.set.length, 1);
  assert.equal(transport.calls.set[0].key, "growth");
  assert.deepEqual(JSON.parse(transport.calls.set[0].value), { schemaVersion: 3, value });
  assert.equal(transport.calls.set[0].value, envelope(value));

  const loaded = await store.load();
  assert.equal(transport.calls.get.length, 1);
  assert.equal(loaded, value);
});

test("save failure propagates and leaves the previous cache intact", async () => {
  const transport = fakeTransport({
    initial: envelope({ growth: 2, seen: [] }),
    set: async () => { throw new Error("state_set failed"); },
  });
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  const before = await store.load();
  assert.deepEqual(before, { growth: 2, seen: [] });

  await assert.rejects(store.save({ growth: 5, seen: [] }), /state_set failed/);
  assert.equal(transport.calls.set.length, 1);

  const after = await store.load();
  assert.equal(after, before);
});

test("an unserializable value rejects before any write", async () => {
  const transport = fakeTransport();
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  await store.load();
  await assert.rejects(store.save({ growth: 1n, seen: [] }), TypeError);
  assert.equal(transport.calls.set.length, 0);

  const loaded = await store.load();
  assert.deepEqual(loaded, DEFAULT_VALUE);
});

test("save before a successful load is refused so defaults never overwrite an archive", async () => {
  const transport = fakeTransport();
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  await assert.rejects(store.save({ growth: 3, seen: [] }), /before the first successful load/);
  assert.equal(transport.calls.set.length, 0);
});

test("a corrupted archive falls back, blocks writes, and reload recovers after repair", async () => {
  const options = { get: () => "not json at all" };
  const transport = fakeTransport(options);
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  const value = await store.load();
  assert.deepEqual(value, DEFAULT_VALUE);
  assert.deepEqual(store.health(), { loaded: true, fellBack: true });
  await assert.rejects(store.save({ growth: 5, seen: [] }), /fell back to defaults/);
  assert.equal(transport.calls.set.length, 0);

  delete options.get;
  options.initial = envelope({ growth: 4, seen: ["repaired"] });
  const reloaded = await store.reload();
  assert.equal(reloaded.growth, 4);
  assert.deepEqual(store.health(), { loaded: true, fellBack: false });
  await store.save({ growth: 6, seen: [] });
  assert.equal(transport.calls.set.length, 1);
  assert.deepEqual(JSON.parse(transport.calls.set[0].value), { schemaVersion: 3, value: { growth: 6, seen: [] } });
});

test("a missing record is a clean empty store, not a fallback", async () => {
  const transport = fakeTransport();
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  await store.load();
  assert.deepEqual(store.health(), { loaded: true, fellBack: false });
});

test("reload during an in-flight load discards the stale read", async () => {
  let release;
  const firstRead = new Promise(resolve => { release = resolve; });
  let reads = 0;
  const transport = {
    async get() {
      reads += 1;
      if (reads === 1) { await firstRead; return envelope({ growth: 1, seen: [] }); }
      return envelope({ growth: 99, seen: ["fresh"] });
    },
    async set() {},
  };
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  const stale = store.load();
  const fresh = store.reload();
  release();

  const [staleValue, freshValue] = await Promise.all([stale, fresh]);
  assert.equal(freshValue.growth, 99, "reload reads the archive after the swap");
  assert.equal(staleValue.growth, 99, "a read that started before reload must not resurrect the old snapshot");
  assert.equal((await store.load()).growth, 99);
  assert.deepEqual(store.health(), { loaded: true, fellBack: false });
});

test("concurrent saves keep the newest value in the cache regardless of resolution order", async () => {
  let releaseSlow;
  const slow = new Promise(resolve => { releaseSlow = resolve; });
  const transport = {
    async get() { return null; },
    async set(key, value) {
      if (value.includes("slow")) await slow;
    },
  };
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  await store.load();
  const slowSave = store.save({ growth: 1, seen: ["slow"] });
  const fastSave = store.save({ growth: 2, seen: ["fast"] });
  releaseSlow();
  await Promise.all([slowSave, fastSave]);

  assert.deepEqual((await store.load()).seen, ["fast"], "the cache must keep the newest save");
});

test("reset persists a fresh default and returns it", async () => {
  const transport = fakeTransport();
  const { spec, calls } = makeSpec();
  const store = createStateStore(transport, spec);

  const value = await store.reset();

  assert.deepEqual(value, DEFAULT_VALUE);
  assert.equal(calls.createDefault, 1);
  assert.equal(transport.calls.set.length, 1);
  assert.deepEqual(JSON.parse(transport.calls.set[0].value), { schemaVersion: 3, value: DEFAULT_VALUE });

  const loaded = await store.load();
  assert.equal(loaded, value);
  assert.equal(transport.calls.get.length, 0);
});

test("reset propagates a save failure", async () => {
  const transport = fakeTransport({ set: async () => { throw new Error("reset failed"); } });
  const { spec } = makeSpec();
  const store = createStateStore(transport, spec);

  await assert.rejects(store.reset(), /reset failed/);
  assert.equal(transport.calls.set.length, 1);
});

test("the configured key and schema version are used verbatim", async () => {
  const transport = fakeTransport({ initial: envelope({ growth: 3 }, 11) });
  const { spec, calls } = makeSpec({ key: "little-tomato.growth", schemaVersion: 11 });
  const store = createStateStore(transport, spec);

  const value = await store.load();
  assert.deepEqual(value, { growth: 3, seen: [] });
  assert.deepEqual(transport.calls.get, ["little-tomato.growth"]);
  assert.equal(calls.normalize, 1);
});

test("an unusable transport or spec is rejected at construction time", () => {
  const transport = fakeTransport();
  const validSpec = makeSpec().spec;

  assert.throws(() => createStateStore(null, validSpec), TypeError);
  assert.throws(() => createStateStore({ get() {} }, validSpec), TypeError);
  assert.throws(() => createStateStore({ set() {} }, validSpec), TypeError);

  assert.throws(() => createStateStore(transport, null), TypeError);
  assert.throws(() => createStateStore(transport, { ...validSpec, key: "" }), TypeError);
  assert.throws(() => createStateStore(transport, { ...validSpec, key: 42 }), TypeError);
  assert.throws(() => createStateStore(transport, { ...validSpec, schemaVersion: -1 }), TypeError);
  assert.throws(() => createStateStore(transport, { ...validSpec, schemaVersion: 1.5 }), TypeError);
  assert.throws(() => createStateStore(transport, { ...validSpec, schemaVersion: "1" }), TypeError);
  assert.throws(() => createStateStore(transport, { ...validSpec, normalize: null }), TypeError);
  assert.throws(() => createStateStore(transport, { ...validSpec, createDefault: null }), TypeError);
});
