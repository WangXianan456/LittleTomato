import test from "node:test";
import assert from "node:assert/strict";
import { characters } from "../src/characters.ts";
import {
  MAX_LINE_CHARS,
  MAX_SHORT_CHARS,
  aboutUiLines,
  characterLines,
  expandTemplates,
  followUpReminderTemplates,
  interactionLines,
  packUiLines,
  recoveryLines,
  reminderActionLines,
  reminderTemplates,
  restRitualLines,
  snoozeLines,
  speechLines,
  validateContent,
  validateLine,
} from "../src/lines.ts";

const names = characters.map(item => item.name);

test("every character speaks to every interaction within the length contract", () => {
  for (const character of characters) {
    for (const kind of ["pet", "wave", "stretch"]) {
      const line = interactionLines[character.id]?.[kind];
      assert.ok(line, `${character.id} is missing a ${kind} line`);
      assert.equal(validateLine(line), null, `${character.id}/${kind}: ${line}`);
    }
  }
});

test("the interaction table has no orphan or missing character entries", () => {
  assert.deepEqual(Object.keys(interactionLines).sort(), characters.map(item => item.id).sort());
});

test("every reminder template stays within the limit for every character", () => {
  const lines = [
    ...expandTemplates(reminderTemplates, names),
    ...expandTemplates(followUpReminderTemplates, names),
  ];
  assert.ok(lines.length > 0);
  for (const line of lines) {
    assert.equal(validateLine(line), null, line);
    assert.ok(line.includes("和") || line.includes("，"), line);
  }
});

test("every character has a greeting and a reply that pass the contract", () => {
  for (const character of characters) {
    const lines = characterLines[character.id];
    assert.ok(lines, `${character.id} is missing greeting/reply`);
    for (const key of ["greeting", "reply"]) {
      assert.equal(validateLine(lines[key]), null, `${character.id}/${key}: ${lines[key]}`);
    }
  }
  assert.deepEqual(Object.keys(characterLines).sort(), characters.map(item => item.id).sort());
});

test("action labels and snooze copy stay short and within the contract", () => {
  for (const label of Object.values(reminderActionLines)) {
    assert.equal(validateLine(label, MAX_SHORT_CHARS), null, label);
  }
  assert.equal(validateLine(snoozeLines.soon), null);
  for (const minutes of [0, 1, 5, 15, 60]) {
    assert.equal(validateLine(snoozeLines.remaining(minutes)), null);
  }
});

test("validateContent passes for the whole table and counts every entry", () => {
  const { issues, checked } = validateContent();
  assert.deepEqual(issues, []);
  assert.ok(checked > 80, `expected a meaningful number of entries, got ${checked}`);
});

function stringEntries(value) {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(stringEntries);
  return [];
}

/**
 * Total entries `validateContent()` must check. Update this number (and this
 * comment) whenever a new copy table is registered, so unregistered copy
 * cannot slip into a component as a bare string.
 */
const REGISTERED_CONTENT_ENTRIES = 609;

test("aboutUiLines is fully registered and stays inside the contract", () => {
  const statics = [
    aboutUiLines.title,
    ...aboutUiLines.localFirst,
    aboutUiLines.updateNote,
    aboutUiLines.releaseLabel,
    aboutUiLines.releaseAddress,
    aboutUiLines.releaseHint,
    aboutUiLines.unknownVersion,
  ];
  assert.ok(statics.length >= 8);
  for (const line of statics) assert.equal(validateLine(line), null, line);
  assert.equal(validateLine(aboutUiLines.releaseLabel, MAX_SHORT_CHARS), null);
  for (const version of ["1.5.0", "10.2.3"]) {
    assert.equal(validateLine(aboutUiLines.versionLabel(version), MAX_LINE_CHARS), null, version);
  }
  // 更新入口是纯文本：地址不带协议头，也不含 HTML。
  assert.equal(/https?:\/\//.test(aboutUiLines.releaseAddress), false);
  const { issues, checked } = validateContent();
  assert.deepEqual(issues, []);
  assert.equal(checked, REGISTERED_CONTENT_ENTRIES);
});

test("restRitualLines is fully registered and grows the validateContent count", () => {
  const entries = stringEntries(restRitualLines);
  assert.ok(entries.length > 0);
  const { issues, checked } = validateContent();
  assert.deepEqual(issues, []);
  assert.equal(checked, REGISTERED_CONTENT_ENTRIES);
});

test("restRitualLines passes the contract and its action labels stay short", () => {
  for (const line of stringEntries(restRitualLines)) {
    assert.equal(validateLine(line), null, line);
  }
  for (const label of Object.values(restRitualLines.actions)) {
    assert.equal(validateLine(label, MAX_SHORT_CHARS), null, label);
  }
});

test("restRitualLines keeps a neutral, non-medical tone", () => {
  const copy = stringEntries(restRitualLines).join("\n");
  assert.match(copy, /不是医疗建议/);
  assert.match(copy, /身体不适请停止/);
  for (const forbidden of ["治疗", "预防", "保证", "必须", "失败"]) {
    assert.equal(copy.includes(forbidden), false, `unexpected wording: ${forbidden}`);
  }
});

test("recovery and speech lines stay within the limit", () => {
  for (const line of [...Object.values(recoveryLines), ...Object.values(speechLines)]) {
    assert.equal(validateLine(line), null, line);
  }
});

test("packUiLines is registered and states that role switching is unsupported", () => {
  const entries = stringEntries(packUiLines);
  assert.ok(entries.length > 0);
  for (const line of entries) assert.equal(validateLine(line), null, line);
  // 这一页只做格式校验：说明必须明确写出“暂不支持切换角色”。
  assert.match(packUiLines.disclaimer, /暂不支持切换角色/);
  const shortLabels = [
    packUiLines.tabLabel,
    packUiLines.remove,
    packUiLines.issues.label,
    ...Object.values(packUiLines.status),
    ...Object.values(packUiLines.labels),
  ];
  for (const label of shortLabels) assert.equal(validateLine(label, MAX_SHORT_CHARS), null, label);
  // 模板展开后同样要在长句上限内；正文数据（角色包名称、校验器问题）不受此限。
  for (const line of [
    packUiLines.removeAria("示例角色"),
    packUiLines.issues.prefix(1, "REQUIRED"),
    packUiLines.issues.prefix(2, "INVALID_JSON"),
    packUiLines.importValid("示例角色", "1.0.0"),
    packUiLines.importValid("Sample Pack", "2.3.4-beta.1"),
    packUiLines.importInvalid(1),
    packUiLines.importInvalid(20),
    packUiLines.listLimit(20),
  ]) {
    assert.equal(validateLine(line), null, line);
  }
  assert.match(packUiLines.importValid("示例角色", "1.0.0"), /示例角色/);
  assert.match(packUiLines.importInvalid(3), /3/);
  // 文案里不得出现协议头，也不得承诺加载 / 渲染 / 切换角色。
  assert.equal(/https?:\/\//.test(entries.join("\n")), false);
  assert.equal(/切换角色/.test(packUiLines.subtitle), false, "只有 disclaimer 说明暂不支持切换角色");
  const { issues, checked } = validateContent();
  assert.deepEqual(issues, []);
  assert.equal(checked, REGISTERED_CONTENT_ENTRIES);
});

test("the validator rejects empty, long, markup and control characters", () => {
  assert.equal(validateLine("好的，我陪着你。"), null);
  assert.match(validateLine(""), /不能为空/);
  assert.match(validateLine("   "), /不能为空/);
  assert.match(validateLine(42), /字符串/);
  assert.match(validateLine("好".repeat(MAX_LINE_CHARS + 1)), /超过/);
  // Counted by code point, so a 40-emoji line is exactly at the limit.
  assert.equal(validateLine("🍅".repeat(MAX_LINE_CHARS)), null);
  assert.match(validateLine("<script>alert(1)</script>"), /HTML/);
  assert.match(validateLine("第一行\n第二行"), /控制字符/);
  assert.match(validateLine(" 前后有空白 "), /首尾不要留空白/);
  assert.match(validateLine("这条按钮文案太长了超过十二字", MAX_SHORT_CHARS), /超过 12 字/);
});
