import test from "node:test";
import assert from "node:assert/strict";
import { primaryAction } from "../src/timer.ts";
import { petWindowLines } from "../src/lines.ts";

/**
 * 桌宠主按钮的文案有两个来源：`timer.ts` 的 `primaryAction()` 与 `petWindowLines.timerButtons`。
 * App 现在按状态从表里取；这条测试锁住两者不漂移（timer.ts 是冻结的 UI 逻辑，不该被本轮改动）。
 */
function snapshot(overrides) {
  return {
    phase: "focus",
    status: "ready",
    plannedSeconds: 1500,
    remainingSeconds: 1500,
    elapsedMs: 0,
    rounds: 0,
    recovery: false,
    ...overrides,
  };
}

test("primaryAction labels stay identical to the registered pet-window buttons", () => {
  const cases = [
    [snapshot({ status: "ready" }), petWindowLines.timerButtons.start],
    [snapshot({ status: "running" }), petWindowLines.timerButtons.pause],
    [snapshot({ status: "paused" }), petWindowLines.timerButtons.resume],
    [snapshot({ status: "completed", phase: "focus" }), petWindowLines.timerButtons.rest],
    [snapshot({ status: "completed", phase: "short_break" }), petWindowLines.timerButtons.focus],
    [snapshot({ status: "completed", phase: "long_break" }), petWindowLines.timerButtons.focus],
  ];
  for (const [timer, expected] of cases) {
    assert.equal(primaryAction(timer).label, expected, `${timer.status}/${timer.phase}`);
  }
});

test("the four timer status words are the registered ones", () => {
  assert.equal(petWindowLines.timerStates.running, "进行中");
  assert.equal(petWindowLines.timerStates.paused, "已暂停");
  assert.equal(petWindowLines.timerStates.completed, "已完成");
  assert.equal(petWindowLines.timerStates.ready, "准备好了");
  assert.equal(petWindowLines.timerStates.preparing, "正在准备");
});
