import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_LINE_CHARS,
  MAX_SHORT_CHARS,
  aboutUiLines,
  validateContent,
  validateLine,
} from "../src/lines.ts";

const aboutSource = readFileSync(new URL("../src/AboutCard.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const settingsSource = readFileSync(new URL("../src/SettingsPanel.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** 去掉注释与 import 后的源码：用户可见文案必须全部来自 lines.ts。 */
function stripped(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, "")
    .replace(/import\s+"[^"]+";/g, "")
    .replace(/\/\/[^\n]*/g, "");
}

test("AboutCard.tsx 不内联任何中文字面量", () => {
  const source = stripped(aboutSource);
  assert.ok(source.includes("aboutUiLines"), "AboutCard.tsx 应该从 lines.ts 的 aboutUiLines 取文案");
  const offenders = source.split("\n").filter(line => /[\u4e00-\u9fff]/.test(line));
  assert.deepEqual(offenders, [], `AboutCard.tsx 仍内联中文：\n${offenders.join("\n")}`);
});

test("AboutCard.tsx 不联网、不含外链、不是可点击跳转", () => {
  for (const pattern of ["https://", "http://", "fetch(", "XMLHttpRequest", "WebSocket", "window.open", "eval("]) {
    assert.equal(aboutSource.includes(pattern), false, `AboutCard.tsx 不应出现 ${pattern}`);
  }
  assert.equal(/<a\b|href=|onClick|<button/.test(aboutSource), false, "关于卡是只读卡片：不放链接、按钮或点击处理");
});

test("AboutCard.tsx 的文案全部来自 aboutUiLines", () => {
  assert.ok(aboutSource.includes('import { aboutUiLines } from "./lines";'), "AboutCard.tsx 必须 import aboutUiLines");
  const source = stripped(aboutSource);
  for (const key of ["title", "versionLabel", "unknownVersion", "localFirst", "updateNote", "releaseLabel", "releaseAddress", "releaseHint"]) {
    assert.ok(source.includes(`aboutUiLines.${key}`), `AboutCard.tsx 没有使用 aboutUiLines.${key}`);
  }
  // 地址只当文本渲染：不包进链接/可点击元素，也不拼协议头。
  assert.ok(source.includes('className="about-release-address"'), "地址应渲染为纯文本节点");
  assert.equal(source.includes('href='), false, "地址不能渲染成链接");
});

test("getVersion() 只在挂载时读一次，失败与超时都回退占位符", () => {
  assert.ok(aboutSource.includes('from "@tauri-apps/api/app"'), "版本号应取自 @tauri-apps/api/app");
  assert.ok(aboutSource.includes("getVersion"), "AboutCard.tsx 必须调用 getVersion");
  const calls = stripped(aboutSource).match(/getVersion\(\)/g) ?? [];
  assert.equal(calls.length, 1, `getVersion() 只应在挂载时调用一次，实际 ${calls.length} 次`);
  assert.ok(aboutSource.includes("Promise.race"), "getVersion 需要一个超时竞速");
  assert.ok(aboutSource.includes("VERSION_TIMEOUT_MS"), "应声明版本读取的超时时长");
  assert.ok(aboutSource.includes("window.setTimeout"), "超时需要用定时器兜底");
  assert.ok(aboutSource.includes(".catch("), "getVersion 失败时必须 catch 并回退");
  assert.ok(aboutSource.includes("aboutUiLines.unknownVersion"), "失败/超时都应回退到占位符文案");
  // 挂载阶段不阻塞渲染：读取结果只通过 setState 落地。
  assert.match(stripped(aboutSource), /useState<string \| null>\(null\)/);
});

test("SettingsPanel 在“通用”页、隐私卡之后渲染 AboutCard", () => {
  assert.ok(settingsSource.includes('import AboutCard from "./AboutCard";'), "SettingsPanel.tsx 必须 import AboutCard");
  const general = settingsSource.split("\n").find(line => line.includes('tab === "general"'));
  assert.ok(general, "SettingsPanel.tsx 应保留 general 分区");
  assert.ok(general.includes("<AboutCard />"), "通用页应渲染 <AboutCard />");
  assert.ok(
    general.indexOf('<div className="privacy-card">') < general.indexOf("<AboutCard />"),
    "AboutCard 应排在隐私卡之后",
  );
});

test("aboutUiLines 的文案都合规、无外链且已登记", () => {
  const statics = [
    aboutUiLines.title,
    ...aboutUiLines.localFirst,
    aboutUiLines.updateNote,
    aboutUiLines.releaseLabel,
    aboutUiLines.releaseAddress,
    aboutUiLines.releaseHint,
    aboutUiLines.unknownVersion,
  ];
  for (const line of statics) {
    assert.equal(validateLine(line), null, line);
    assert.equal(/https?:\/\//.test(line), false, `文案里不应出现协议头：${line}`);
  }
  assert.equal(validateLine(aboutUiLines.releaseLabel, MAX_SHORT_CHARS), null);
  for (const version of ["1.5.0", "10.2.3"]) {
    assert.equal(validateLine(aboutUiLines.versionLabel(version), MAX_LINE_CHARS), null, version);
  }
  assert.ok(aboutUiLines.localFirst.length >= 2 && aboutUiLines.localFirst.length <= 3, "本地优先说明应为 2–3 句");
  const { issues, checked } = validateContent();
  assert.deepEqual(issues, []);
  assert.ok(checked > 556, `aboutUiLines 应登记进 validateContent，当前只检查了 ${checked} 条`);
});
