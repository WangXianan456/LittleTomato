import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  REDUCED_MOTION_QUERY,
  effectiveReducedMotion,
  systemPrefersReducedMotion,
} from "../src/reducedMotion.ts";

function readerReturning(result) {
  const calls = [];
  const fn = (query) => {
    calls.push(query);
    return result;
  };
  fn.calls = calls;
  return fn;
}

function readerThrowing() {
  return () => {
    throw new Error("matchMedia is unavailable");
  };
}

test("exports the canonical prefers-reduced-motion query", () => {
  assert.equal(REDUCED_MOTION_QUERY, "(prefers-reduced-motion: reduce)");
});

test("returns false when no matchMedia reader is injected", () => {
  for (const missing of [undefined, null]) {
    let result;
    assert.doesNotThrow(() => {
      result = systemPrefersReducedMotion(missing);
    });
    assert.equal(result, false);
    let effective;
    assert.doesNotThrow(() => {
      effective = effectiveReducedMotion(false, missing);
    });
    assert.equal(effective, false);
  }
  assert.equal(systemPrefersReducedMotion(), false);
  assert.equal(effectiveReducedMotion(false), false);
});

test("queries exactly (prefers-reduced-motion: reduce) through the injected reader", () => {
  for (const matches of [true, false]) {
    const fn = readerReturning({ matches });
    systemPrefersReducedMotion(fn);
    assert.deepEqual(fn.calls, ["(prefers-reduced-motion: reduce)"]);
    const traffic = readerReturning({ matches });
    effectiveReducedMotion(false, traffic);
    assert.deepEqual(traffic.calls, ["(prefers-reduced-motion: reduce)"]);
  }
});

test("reads matches strictly: only a literal true means the system prefers reduced motion", () => {
  assert.equal(systemPrefersReducedMotion(readerReturning({ matches: true })), true);
  assert.equal(systemPrefersReducedMotion(readerReturning({ matches: false })), false);
  for (const malformed of [
    { matches: "true" },
    { matches: 1 },
    { matches: undefined },
    {},
    null,
    undefined,
    0,
    "",
    "yes",
    [],
  ]) {
    assert.equal(systemPrefersReducedMotion(readerReturning(malformed)), false, JSON.stringify(malformed));
  }
});

test("a throwing reader degrades to no system preference instead of throwing", () => {
  assert.doesNotThrow(() => systemPrefersReducedMotion(readerThrowing()));
  assert.equal(systemPrefersReducedMotion(readerThrowing()), false);
  assert.equal(effectiveReducedMotion(false, readerThrowing()), false);
  assert.equal(effectiveReducedMotion(true, readerThrowing()), true);
});

test("never reads the ambient global matchMedia", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  let ambientCalls = 0;
  try {
    globalThis.matchMedia = (query) => {
      ambientCalls += 1;
      return { matches: true, media: query };
    };
    assert.equal(systemPrefersReducedMotion(), false);
    assert.equal(systemPrefersReducedMotion(undefined), false);
    assert.equal(effectiveReducedMotion(false), false);
    assert.equal(ambientCalls, 0);

    const injected = readerReturning({ matches: true });
    assert.equal(systemPrefersReducedMotion(injected), true);
    assert.equal(ambientCalls, 0);
  } finally {
    if (previous) Object.defineProperty(globalThis, "matchMedia", previous);
    else delete globalThis.matchMedia;
  }
});

test("effectiveReducedMotion ORs the settings flag with the system preference", () => {
  const cases = [
    [false, () => ({ matches: false }), false],
    [false, () => ({ matches: true }), true],
    [true, () => ({ matches: false }), true],
    [true, () => ({ matches: true }), true],
    [false, undefined, false],
    [true, undefined, true],
    [false, readerThrowing(), false],
    [true, readerThrowing(), true],
  ];
  for (const [settingValue, matchMediaFn, expected] of cases) {
    let result;
    assert.doesNotThrow(() => {
      result = effectiveReducedMotion(settingValue, matchMediaFn);
    });
    assert.equal(result, expected);
    assert.equal(typeof result, "boolean");
  }
});

test("only a literal true setting counts as enabled; other values defer to the system", () => {
  for (const settingValue of [1, "true", "false", null, {}, [], 0]) {
    assert.equal(
      effectiveReducedMotion(settingValue, () => ({ matches: false })),
      false,
      JSON.stringify(settingValue),
    );
    assert.equal(
      effectiveReducedMotion(settingValue, () => ({ matches: true })),
      true,
      JSON.stringify(settingValue),
    );
  }
  assert.equal(effectiveReducedMotion(undefined, () => ({ matches: true })), true);
});

test("calls the injected reader at most once per evaluation and stays deterministic", () => {
  let calls = 0;
  const fn = () => {
    calls += 1;
    return { matches: true };
  };
  for (let index = 0; index < 3; index += 1) {
    assert.equal(systemPrefersReducedMotion(fn), true);
  }
  assert.equal(calls, 3);

  const stable = readerReturning({ matches: false });
  const first = systemPrefersReducedMotion(stable);
  const second = systemPrefersReducedMotion(stable);
  assert.equal(first, second);
  assert.equal(first, false);
});

test("the source is dependency-free and touches no global window, document or storage", async () => {
  const source = await readFile(new URL("../src/reducedMotion.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m);
  assert.ok(source.includes('"(prefers-reduced-motion: reduce)"'));
  for (const forbidden of [
    "window.",
    "document.",
    "globalThis",
    "matchMedia(",
    "requestAnimationFrame",
    "setTimeout",
    "Date.now",
    "performance.now",
    "localStorage",
    "sessionStorage",
    "fetch(",
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected ${forbidden}`);
  }
  assert.equal(/[\u4e00-\u9fff]/.test(source), false, "no user-facing copy in this module");
});
