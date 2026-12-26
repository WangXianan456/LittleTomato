import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_ARIA_CHARS,
  MAX_LINE_CHARS,
  MAX_SHORT_CHARS,
  petWindowLines,
  validateLine,
} from "../src/lines.ts";

/** 迁移前 `App.tsx` 里这些文案直接写在组件里；现在渲染值必须与这些字符串逐字相同。 */
const expected = {
  timerStates: {
    running: "进行中",
    paused: "已暂停",
    completed: "已完成",
    ready: "准备好了",
    preparing: "正在准备",
  },
  timerButtons: {
    start: "开始",
    pause: "暂停",
    resume: "继续",
    rest: "休息",
    focus: "专注",
    preparing: "准备中",
  },
  timerCard: {
    aria: "计时器",
    progressAria: "本轮进度",
    skipAria: "跳过，回到专注",
    resetAria: "提前结束并重置",
  },
  bubbleDragTitle: "拖动气泡也可以移动小番茄",
  petAriaLabel: "和小番茄说话；按住拖动可移动",
  petAriaDescription: "单击摸摸，双击展开或收起信息，按住拖动，右键打开互动；键盘 Enter 或空格切换信息",
  footerProgress: "已完成 3 次 · 刚冒芽",
  footerInteractions: "互动",
  footerSettings: "设置",
  footerCollapse: "收起",
  openInteractionsAria: "打开互动",
  openSettingsAria: "打开设置",
  settingsTitle: "设置",
  collapseAria: "收起信息栏",
  reminderAria: "小番茄的提醒",
  reminderSnoozed: "已延后，还有 5 分钟",
  snoozeOptionsAria: "延后提醒时间",
  snoozeMinutes: "5 分钟",
  interactionsAria: "伙伴互动",
  interactionsTitle: "和小番茄待一会儿",
  interactionsCloseAria: "关闭互动",
  interactionsHintFirst: "点击角色也能摸摸它，按住可以拖动。",
  interactionsHintSecond: "互动不会暂停或重置你的计时。",
  quitDialog: {
    title: "退出小番茄",
    confirm: "保存并退出",
    body: "先休息一下？计时进度会保存，下次回来可以继续。",
  },
  resetDialog: {
    title: "结束这一轮？",
    cancel: "继续这一轮",
    confirm: "结束并重置",
    body: "这一轮不会计入已完成次数。想稍后继续，可以先取消再暂停。",
  },
};

/**
 * 去掉注释与 import 后的 `App.tsx`：用户可见文案必须全部来自 `lines.ts`，
 * 组件里不允许再出现中文字面量（`data-*`、类名与 ASCII 符号不受影响）。
 */
function strippedAppSource() {
  return readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, "")
    .replace(/import\s+"[^"]+";/g, "")
    .replace(/\/\/[^\n]*/g, "");
}

test("App.tsx 不再内联任何中文字面量", () => {
  const source = strippedAppSource();
  assert.ok(source.includes("petWindowLines"), "App.tsx 应该从 lines.ts 的 petWindowLines 取文案");
  // 全角标点、CJK 扩展与全角字母都算“散落文案”，不能只查基本汉字区。
  const CJK_AND_PUNCTUATION = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;
  const offenders = source.split("\n").filter(line => CJK_AND_PUNCTUATION.test(line));
  assert.deepEqual(offenders, [], `App.tsx 仍内联中文：\n${offenders.join("\n")}`);
  // 属性值同样必须是表里的表达式，而不是写死的字符串。
  for (const attribute of ["aria-label=", "aria-description=", "title="]) {
    assert.equal(source.includes(`${attribute}"`), false, `App.tsx must not hardcode ${attribute}"..."`);
  }
  // 互动面板只是条件渲染：关闭时不得留下悬空的 aria-controls IDREF。
  assert.ok(source.includes("aria-controls={interactionOpen ? interactionsId : undefined}"), "the interaction control must be conditional");
  assert.equal(source.includes("aria-controls={interactionsId}"), false, "a closed panel must not leave a dangling aria-controls");
});

test("petWindowLines 的计时状态词与按钮标签逐字沿用迁移前的文案", () => {
  for (const [key, line] of Object.entries(expected.timerStates)) {
    assert.equal(petWindowLines.timerStates[key], line);
  }
  for (const [key, line] of Object.entries(expected.timerButtons)) {
    assert.equal(petWindowLines.timerButtons[key], line);
  }
  for (const [key, line] of Object.entries(expected.timerCard)) {
    assert.equal(petWindowLines.timerCard[key], line);
  }
});

test("petWindowLines 的静态 chrome 文案与迁移前一致", () => {
  assert.equal(petWindowLines.bubble.dragTitle, expected.bubbleDragTitle);
  assert.equal(petWindowLines.pet.ariaDescription, expected.petAriaDescription);
  assert.equal(petWindowLines.footer.interactions, expected.footerInteractions);
  assert.equal(petWindowLines.footer.settings, expected.footerSettings);
  assert.equal(petWindowLines.footer.collapse, expected.footerCollapse);
  assert.equal(petWindowLines.footer.openInteractionsAria, expected.openInteractionsAria);
  assert.equal(petWindowLines.footer.openSettingsAria, expected.openSettingsAria);
  assert.equal(petWindowLines.footer.settingsTitle, expected.settingsTitle);
  assert.equal(petWindowLines.footer.collapseAria, expected.collapseAria);
  assert.equal(petWindowLines.reminder.snoozeOptionsAria, expected.snoozeOptionsAria);
  assert.equal(petWindowLines.interactions.panelAria, expected.interactionsAria);
  assert.equal(petWindowLines.interactions.closeAria, expected.interactionsCloseAria);
  assert.deepEqual(petWindowLines.interactions.options, { pet: "摸摸", wave: "打招呼", stretch: "伸懒腰" });
  assert.equal(petWindowLines.interactions.hintFirst, expected.interactionsHintFirst);
  assert.equal(petWindowLines.interactions.hintSecond, expected.interactionsHintSecond);
  for (const [key, line] of Object.entries(expected.quitDialog)) assert.equal(petWindowLines.dialogs.quit[key], line);
  for (const [key, line] of Object.entries(expected.resetDialog)) assert.equal(petWindowLines.dialogs.reset[key], line);
});

test("petWindowLines 的模板函数对样例输入输出与迁移前逐字相同", () => {
  assert.equal(petWindowLines.pet.ariaLabel("小番茄"), expected.petAriaLabel);
  assert.equal(petWindowLines.reminder.panelAria("小番茄"), expected.reminderAria);
  assert.equal(petWindowLines.reminder.snoozed("还有 5 分钟"), expected.reminderSnoozed);
  assert.equal(petWindowLines.reminder.snoozeMinutes(5), expected.snoozeMinutes);
  assert.equal(petWindowLines.footer.progress(3, "刚冒芽"), expected.footerProgress);
  assert.equal(petWindowLines.interactions.title("小番茄"), expected.interactionsTitle);
  // 名字、次数、分钟都只是插值，不改变周围的字面量。
  assert.equal(petWindowLines.footer.progress(42, "结出小果"), "已完成 42 次 · 结出小果");
  assert.equal(petWindowLines.reminder.snoozeMinutes(15), "15 分钟");
});

test("petWindowLines 的每条文案都在长度契约内", () => {
  for (const line of Object.values(expected.timerStates)) assert.equal(validateLine(line, MAX_SHORT_CHARS), null, line);
  for (const line of Object.values(expected.timerButtons)) assert.equal(validateLine(line, MAX_SHORT_CHARS), null, line);
  assert.equal(validateLine(petWindowLines.pet.ariaDescription, MAX_ARIA_CHARS), null);
  assert.equal(validateLine(petWindowLines.dialogs.quit.body, MAX_LINE_CHARS), null);
  assert.equal(validateLine(petWindowLines.dialogs.reset.body, MAX_LINE_CHARS), null);
});
