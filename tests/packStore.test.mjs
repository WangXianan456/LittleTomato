import test from "node:test";
import assert from "node:assert/strict";
import {
  PACK_ISSUE_LIMIT,
  PACK_ISSUE_MESSAGE_LIMIT,
  PACK_LIST_LIMIT,
  PACK_LIST_MAX_BYTES,
  addPackEntry,
  clampIssues,
  emptyPackList,
  fitPackList,
  normalizePackList,
  removePackEntry,
  summarizePackList,
} from "../src/packStore.ts";

/** 一条通过校验的清单记录；测试只关心结构与行为，不关心真实 manifest。 */
function entry(overrides = {}) {
  return {
    id: "little-sprout",
    name: "Little Sprout",
    version: "1.0.0",
    author: "Example Creator",
    license: "CC-BY-4.0",
    checkedAtMs: 1000,
    issues: [],
    status: "valid",
    ...overrides,
  };
}

function invalidEntry(overrides = {}) {
  return entry({
    id: "broken",
    name: "Broken",
    status: "invalid",
    issues: [{ code: "REQUIRED", message: "$.id · Missing required field: id." }],
    ...overrides,
  });
}

function list(entries) {
  return { schemaVersion: 1, entries };
}

function snapshot(value) {
  return JSON.stringify(value);
}

test("a valid stored list is rebuilt and keeps only declared fields", () => {
  const stored = {
    schemaVersion: 1,
    entries: [
      { ...entry({ id: "older", checkedAtMs: 5, status: "invalid", issues: [{ code: "INVALID_PATH", message: "$.preview · Asset path must start with \"assets/\".", path: "$.preview" }] }), extra: "dropped" },
      entry({ id: "newer", checkedAtMs: 9 }),
    ],
  };
  const before = snapshot(stored);

  const normalized = normalizePackList(stored);

  assert.ok(normalized);
  assert.equal(normalized.schemaVersion, 1);
  assert.deepEqual(normalized.entries.map(item => item.id), ["newer", "older"]);
  assert.deepEqual(normalized.entries[1], {
    id: "older",
    name: "Little Sprout",
    version: "1.0.0",
    author: "Example Creator",
    license: "CC-BY-4.0",
    checkedAtMs: 5,
    issues: [{ code: "INVALID_PATH", message: "$.preview · Asset path must start with \"assets/\"." }],
    status: "invalid",
  });
  assert.equal("extra" in normalized.entries[1], false, "unknown entry fields must not survive normalization");
  assert.equal(snapshot(stored), before, "normalizePackList must not mutate its input");
});

test("corrupted or foreign payloads normalize to null instead of a partial list", () => {
  const badValues = [
    null,
    undefined,
    0,
    "list",
    [],
    { schemaVersion: 2, entries: [] },
    { schemaVersion: "1", entries: [] },
    { schemaVersion: 1 },
    { schemaVersion: 1, entries: "entries" },
    { schemaVersion: 1, entries: [null] },
    { schemaVersion: 1, entries: [{}] },
    list([entry({ id: "" })]),
    list([entry({ id: "   " })]),
    list([entry({ name: "" })]),
    list([entry({ checkedAtMs: -1 })]),
    list([entry({ checkedAtMs: 1.5 })]),
    list([entry({ checkedAtMs: "1000" })]),
    list([entry({ status: "approved" })]),
    list([entry({ issues: "none" })]),
    list([entry({ issues: [null] })]),
    list([entry({ issues: [{ code: "", message: "m" }] })]),
    list([entry({ issues: [{ code: "REQUIRED", message: "" }] })]),
    // 状态与问题列表必须自洽：通过不能带问题，未通过必须至少一条问题。
    list([entry({ status: "valid", issues: [{ code: "REQUIRED", message: "m" }] })]),
    list([invalidEntry({ issues: [] })]),
  ];
  for (const value of badValues) {
    assert.equal(normalizePackList(value), null, `expected null for ${JSON.stringify(value)}`);
  }
  assert.ok(normalizePackList(emptyPackList()), "an empty list must still normalize");
});

test("an empty list survives normalization", () => {
  assert.deepEqual(normalizePackList(emptyPackList()), { schemaVersion: 1, entries: [] });
});

test("normalization keeps the most recent entry for a duplicated id", () => {
  const normalized = normalizePackList(list([
    entry({ id: "same", checkedAtMs: 3, version: "1.0.0" }),
    entry({ id: "same", checkedAtMs: 7, version: "2.0.0" }),
  ]));
  assert.ok(normalized);
  assert.equal(normalized.entries.length, 1);
  assert.equal(normalized.entries[0].version, "2.0.0");
});

test("normalization trims oversized lists to the newest PACK_LIST_LIMIT entries", () => {
  const stored = list(Array.from({ length: 25 }, (_, index) => entry({ id: `pack-${index}`, checkedAtMs: index })));
  const normalized = normalizePackList(stored);
  assert.ok(normalized);
  assert.equal(PACK_LIST_LIMIT, 20);
  assert.equal(normalized.entries.length, PACK_LIST_LIMIT);
  assert.deepEqual(
    normalized.entries.map(item => item.checkedAtMs),
    Array.from({ length: 20 }, (_, index) => 24 - index),
  );
});

test("normalization is deterministic and returns a fresh object", () => {
  const stored = list([entry({ id: "a", checkedAtMs: 1 }), entry({ id: "b", checkedAtMs: 1 })]);
  const first = normalizePackList(stored);
  const second = normalizePackList(stored);
  assert.deepEqual(first, second);
  assert.notEqual(first, stored);
  assert.deepEqual(first.entries.map(item => item.id), ["a", "b"], "same timestamps keep their stored order");
});

test("adding an entry overwrites the same id and keeps the newest first", () => {
  const base = list([entry({ id: "a", checkedAtMs: 10 }), entry({ id: "b", checkedAtMs: 8 })]);
  const before = snapshot(base);

  const next = addPackEntry(base, entry({ id: "a", checkedAtMs: 12, version: "2.0.0" }));

  assert.deepEqual(next.entries.map(item => item.id), ["a", "b"]);
  assert.equal(next.entries[0].version, "2.0.0");
  assert.equal(next.entries[0].checkedAtMs, 12);
  assert.equal(next.entries.length, 2);
  assert.equal(snapshot(base), before, "addPackEntry must not mutate the input list");
});

test("adding an older entry keeps the list ordered by check time", () => {
  const base = list([entry({ id: "a", checkedAtMs: 10 }), entry({ id: "b", checkedAtMs: 8 })]);
  const next = addPackEntry(base, entry({ id: "c", checkedAtMs: 3 }));
  assert.deepEqual(next.entries.map(item => item.id), ["a", "b", "c"]);
});

test("adding past the limit drops the oldest records", () => {
  const base = list(Array.from({ length: PACK_LIST_LIMIT }, (_, index) => entry({ id: `pack-${index + 1}`, checkedAtMs: index + 1 })));
  const next = addPackEntry(base, entry({ id: "pack-new", checkedAtMs: 100 }));
  assert.equal(next.entries.length, PACK_LIST_LIMIT);
  assert.equal(next.entries[0].id, "pack-new");
  assert.equal(next.entries.some(item => item.id === "pack-1"), false, "the oldest record should be evicted");
});

test("addPackEntry copies the entry and its issues instead of aliasing them", () => {
  const source = invalidEntry({ checkedAtMs: 4 });
  const next = addPackEntry(emptyPackList(), source);
  assert.notEqual(next.entries[0], source);
  assert.notEqual(next.entries[0].issues, source.issues);
  next.entries[0].issues[0].code = "MUTATED";
  next.entries[0].name = "Mutated";
  assert.equal(source.issues[0].code, "REQUIRED");
  assert.equal(source.name, "Broken");
});

test("removing an entry returns a new list and leaves the input untouched", () => {
  const base = list([entry({ id: "a", checkedAtMs: 3 }), entry({ id: "b", checkedAtMs: 2 })]);
  const before = snapshot(base);

  const next = removePackEntry(base, "b");

  assert.deepEqual(next.entries.map(item => item.id), ["a"]);
  assert.equal(snapshot(base), before, "removePackEntry must not mutate the input list");
  assert.deepEqual(removePackEntry(base, "missing").entries.map(item => item.id), ["a", "b"]);
});

test("summarizePackList counts valid and invalid entries", () => {
  const base = list([
    entry({ id: "a", checkedAtMs: 3 }),
    invalidEntry({ id: "b", checkedAtMs: 2 }),
    invalidEntry({ id: "c", checkedAtMs: 1 }),
  ]);
  assert.deepEqual(summarizePackList(base), { total: 3, valid: 1, invalid: 2 });
  assert.deepEqual(summarizePackList(emptyPackList()), { total: 0, valid: 0, invalid: 0 });
});

test("clampIssues caps the count and trims long messages before writing", () => {
  const issues = Array.from({ length: PACK_ISSUE_LIMIT + 5 }, (_, index) => ({ code: `C${index}`, message: `m${index}` }));
  const clamped = clampIssues(issues);
  assert.equal(clamped.issues.length, PACK_ISSUE_LIMIT);
  assert.equal(clamped.dropped, 5);
  const long = clampIssues([{ code: "REQUIRED", message: "x".repeat(PACK_ISSUE_MESSAGE_LIMIT + 200) }]);
  assert.equal(long.issues[0].message.length, PACK_ISSUE_MESSAGE_LIMIT);
});

test("fitPackList keeps the serialized envelope under the byte budget and readable", () => {
  const many = Array.from({ length: PACK_LIST_LIMIT }, (_, index) => invalidEntry({
    id: `pack-${index}`,
    checkedAtMs: 1000 - index,
    issues: Array.from({ length: PACK_ISSUE_LIMIT }, () => ({ code: "REQUIRED", message: "x".repeat(PACK_ISSUE_MESSAGE_LIMIT) })),
  }));
  const oversized = list(many);
  assert.ok(JSON.stringify({ schemaVersion: 1, value: oversized }).length > PACK_LIST_MAX_BYTES, "test fixture must exceed the budget");
  const fitted = fitPackList(oversized);
  assert.ok(JSON.stringify({ schemaVersion: 1, value: fitted.list }).length <= PACK_LIST_MAX_BYTES, "the fitted list fits the budget");
  assert.ok(fitted.evicted > 0 || fitted.truncated > 0, "something had to be dropped");
  assert.ok(normalizePackList(JSON.parse(JSON.stringify(fitted.list))) !== null, "the fitted list must round-trip");
});

test("fitPackList budgets UTF-8 bytes, not UTF-16 code units", () => {
  assert.equal(PACK_LIST_MAX_BYTES, 204_800, "the budget is 200 KiB in bytes");
  const cjk = "中".repeat(PACK_ISSUE_MESSAGE_LIMIT);
  const entries = Array.from({ length: PACK_LIST_LIMIT }, (_, index) => invalidEntry({
    id: `cjk-${index}`,
    checkedAtMs: 100 - index,
    issues: Array.from({ length: PACK_ISSUE_LIMIT }, () => ({ code: "REQUIRED", message: cjk })),
  }));
  const big = list(entries);
  const fitted = fitPackList(big);
  const bytes = new TextEncoder().encode(JSON.stringify({ schemaVersion: 1, value: fitted.list })).length;
  assert.ok(bytes <= PACK_LIST_MAX_BYTES, `fitted list must fit in bytes (got ${bytes})`);
  assert.ok(normalizePackList(JSON.parse(JSON.stringify(fitted.list))) !== null, "the fitted list must still round-trip");
});

test("fitPackList terminates when the budget is smaller than an empty envelope", () => {
  const base = list([invalidEntry({ id: "tiny", checkedAtMs: 1 })]);
  const fitted = fitPackList(base, 10);
  assert.deepEqual(fitted.list, emptyPackList(), "nothing can be saved under a 10-byte budget");
  assert.ok(fitted.evicted > 0);
});

test("normalizePackList tolerates old records with too many issues or long messages", () => {
  const noisy = invalidEntry({
    id: "legacy",
    checkedAtMs: 5,
    issues: Array.from({ length: PACK_ISSUE_LIMIT + 10 }, () => ({ code: "REQUIRED", message: "y".repeat(4500) })),
  });
  const normalized = normalizePackList(JSON.parse(JSON.stringify({ schemaVersion: 1, entries: [noisy] })));
  assert.ok(normalized !== null);
  assert.equal(normalized.entries[0].issues.length, PACK_ISSUE_LIMIT);
  assert.ok(normalized.entries[0].issues.every(issue => issue.message.length <= 4000));
});
