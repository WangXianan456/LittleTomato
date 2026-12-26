import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { packUiLines, validateContent } from "../src/lines.ts";

/**
 * “角色包”页的静态检查：面板只做格式校验与清单展示，不加载 / 不渲染外部角色，
 * 不直接调用 Tauri，所有用户可见文案都来自 `lines.ts`。不启动浏览器、不联网。
 */
const PANEL_PATH = new URL("../src/CharacterPacks.tsx", import.meta.url);
const SETTINGS_PATH = new URL("../src/SettingsPanel.tsx", import.meta.url);
const STORE_PATH = new URL("../src/packStore.ts", import.meta.url);
const CSS_PATH = new URL("../src/SettingsPanel.css", import.meta.url);
const PACKAGE_PATH = new URL("../package.json", import.meta.url);

const panel = readFileSync(PANEL_PATH, "utf8").replace(/\r\n/g, "\n");
const settings = readFileSync(SETTINGS_PATH, "utf8").replace(/\r\n/g, "\n");
const store = readFileSync(STORE_PATH, "utf8").replace(/\r\n/g, "\n");
const css = readFileSync(CSS_PATH, "utf8").replace(/\r\n/g, "\n");

const CJK_AND_PUNCTUATION = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;

/** 去掉注释与 import 后的源码：用户可见文案必须全部来自 lines.ts。 */
function stripped(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/import\s+[\s\S]*?\s+from\s+"[^"]+";/g, "")
    .replace(/import\s+"[^"]+";/g, "")
    .replace(/\/\/[^\n]*/g, "");
}

const strippedPanel = stripped(panel);

test("CharacterPacks.tsx 不内联任何中文字面量，文案全部来自 packUiLines", () => {
  assert.ok(panel.includes('import { packUiLines } from "./lines";'), "面板必须从 lines.ts 取文案");
  const offenders = strippedPanel.split("\n").filter(line => CJK_AND_PUNCTUATION.test(line));
  assert.deepEqual(offenders, [], `CharacterPacks.tsx 仍内联中文：\n${offenders.join("\n")}`);
  for (const key of [
    "title",
    "subtitle",
    "disclaimer",
    "empty",
    "importTitle",
    "importHint",
    "importButton",
    "importing",
    "tooLarge",
    "readFailed",
    "unknownTime",
    "remove",
    "removeAria",
    "status",
    "labels",
    "issues",
  ]) {
    assert.ok(strippedPanel.includes(`packUiLines.${key}`), `CharacterPacks.tsx 没有使用 packUiLines.${key}`);
  }
  // 具体标签也要逐项取自表，而不是就近写字面量。
  for (const key of ["version", "author", "license", "checkedAt", "label", "prefix"]) {
    assert.ok(strippedPanel.includes(`packUiLines.labels.${key}`) || strippedPanel.includes(`packUiLines.issues.${key}`), `缺少 packUiLines 的 ${key}`);
  }
});

test("CharacterPacks.tsx 不直接调用 Tauri、不联网、不执行外部内容", () => {
  const forbidden = [
    "@tauri-apps",
    "invoke(",
    "localStorage",
    "sessionStorage",
    "fetch(",
    "XMLHttpRequest",
    "WebSocket",
    "http://",
    "https://",
    "eval(",
    "window.open",
    "dangerouslySetInnerHTML",
    "<a ",
    "href=",
  ];
  for (const pattern of forbidden) {
    assert.equal(panel.includes(pattern), false, `CharacterPacks.tsx 不应出现 ${pattern}`);
  }
  // 文件只被读成文本：FileReader 而不是任何容器 / 解压 API。
  assert.ok(panel.includes("new FileReader()"), "文件应通过 FileReader 读取");
  assert.ok(panel.includes("reader.readAsText(file)"), "必须按文本读取 manifest");
  assert.equal(/unzip|decompress|blob\.arrayBuffer/i.test(panel), false, "这一页不解压、不解析容器");
});

test("文件选择器只收 JSON，并在每次选择后清空值以便重选同一文件", () => {
  assert.ok(panel.includes('type="file"'), "必须使用原生 file input");
  assert.ok(panel.includes('accept="application/json,.json"'), "只接受 JSON manifest");
  assert.ok(panel.includes('onChange={onFileChange}'), "选择文件后必须触发导入流程");
  assert.ok(panel.includes('input.value = ""'), "onChange 后必须清空 input 的值");
  // 清空发生在开始读取之前：先取文件、清值，再读取。
  const changeHandler = strippedPanel.slice(strippedPanel.indexOf("function onFileChange"));
  assert.ok(changeHandler.indexOf('input.value = ""') < changeHandler.indexOf("beginImport(file)"), "先清空选择值再读取文件");
  assert.ok(strippedPanel.includes("void onImportText(text)"), "文本必须交给父组件的 onImportText");
  assert.ok(strippedPanel.includes("onClick={() => onRemove(entry.id)}"), "每条记录必须能移除");
  assert.equal(panel.includes("<CharacterPacks"), false, "面板自身不再套一层组件");
});

test("问题逐行完整列出：role=list、带问题前缀、不截断", () => {
  assert.ok(panel.includes('<ul role="list" className="pack-issue-list">'), "问题列表必须有显式 role=list");
  assert.ok(panel.includes("{packUiLines.issues.prefix(index + 1, issue.code)}"), "每条问题必须带登记的问题前缀");
  assert.ok(panel.includes("{issue.message}"), "问题正文必须原样渲染");
  assert.equal(/issue\.message\.slice|issue\.message\.substring|line-clamp|text-overflow/.test(panel), false, "问题正文不得截断");
  assert.ok(css.includes(".pack-issue-list"), "问题列表需要自己的样式");
  assert.ok(css.includes(".pack-issue-list { margin: 0; padding-left: 18px; font-size: 11px; line-height: 1.7; overflow-wrap: anywhere; }"), "问题正文应换行而不是截断");
  assert.equal(/\.pack-[^{]*\{[^}]*text-overflow/.test(css), false, "角色包样式不得使用 text-overflow");
  assert.equal(/\.pack-[^{]*\{[^}]*line-clamp/.test(css), false, "角色包样式不得使用行数截断");
});

test("面板展示名称 / 版本 / 作者 / 许可 / 状态 / 校验时间 / 问题列表", () => {
  for (const snippet of [
    "{entry.name}",
    "{entry.version}",
    "{entry.author}",
    "{entry.license}",
    "{packUiLines.status[entry.status]}",
    "{formatCheckedAt(entry.checkedAtMs)}",
    "{packUiLines.labels.version}",
    "{packUiLines.labels.author}",
    "{packUiLines.labels.license}",
    "{packUiLines.labels.checkedAt}",
    "{packUiLines.issues.label}",
  ]) {
    assert.ok(panel.includes(snippet), `缺少展示片段：${snippet}`);
  }
  assert.ok(panel.includes("{list.entries.length === 0"), "必须有空态分支");
  assert.ok(panel.includes("{packUiLines.empty}"), "空态文案必须来自 packUiLines");
});

test("“暂不支持切换角色”的说明来自登记表，而不是组件里的散落字面量", () => {
  assert.match(packUiLines.disclaimer, /暂不支持切换角色/);
  assert.ok(panel.includes("{packUiLines.disclaimer}"), "面板必须渲染登记过的说明");
  assert.equal(strippedPanel.includes("暂不支持切换角色"), false, "说明不能内联在面板里");
  assert.equal(stripped(settings).includes("切换角色"), false, "SettingsPanel 不得自行承诺切换角色");
});

test("SettingsPanel 把 pack tab 排在伙伴小屋之后并渲染 CharacterPacks", () => {
  assert.ok(settings.includes('import CharacterPacks from "./CharacterPacks";'), "SettingsPanel 必须 import CharacterPacks");
  const tabsLine = settings.split("\n").find(line => line.includes("const tabs = ["));
  assert.ok(tabsLine, "必须保留 tabs 表");
  const pack = tabsLine.indexOf('{ id: "pack"');
  assert.ok(pack >= 0, "tabs 表必须有 pack 项");
  assert.ok(tabsLine.indexOf('{ id: "characters"') < pack, "pack 必须排在伙伴小屋之后");
  assert.ok(pack < tabsLine.indexOf('{ id: "timer"'), "pack 必须排在专注与休息之前");
  assert.ok(tabsLine.includes("label: packUiLines.tabLabel"), "pack 的 tab 标签必须来自 packUiLines");
  const content = settings.slice(settings.indexOf("{tab === \"characters\""));
  assert.ok(content.includes('<CharacterPacks list={packs} storeIssue={packStoreIssue} onClear={clearPackList} onImportText={importPackText} onRemove={removePack} />'), "内容区必须渲染受控的 CharacterPacks（含恢复入口）");
  assert.ok(
    settings.indexOf('{tab === "characters"') < settings.indexOf('{tab === "pack"'),
    "内容区里 pack 分区必须紧跟伙伴小屋",
  );
});

test("SettingsPanel 用 stateStore + normalizePackList 读写 ui.characterPacks", () => {
  assert.ok(settings.includes("createStateStore<PackList>"), "必须通过 createStateStore 建清单存储");
  assert.ok(settings.includes('key: "ui.characterPacks"'), "持久化键必须是 ui.characterPacks");
  assert.ok(settings.includes('invoke<string | null>("state_get"'), "读取必须走 state_get");
  assert.ok(settings.includes('invoke<void>("state_set"'), "写入必须走 state_set");
  assert.ok(settings.includes("normalize: normalizePackList"), "读回时必须用 normalizePackList 校验结构");
  assert.ok(settings.includes("createDefault: emptyPackList"), "默认值必须用 emptyPackList");
  assert.ok(settings.includes("store.reload()"), "切到角色包页时必须 reload 重读");
  assert.equal(settings.includes("localStorage"), false, "不得使用 localStorage");
});

test("SettingsPanel 的导入流程是：校验器 → addPackEntry → store.save", () => {
  assert.ok(settings.includes('import { parseCharacterPack, type ValidationIssue } from "./characterPack";'), "必须使用只读校验器 parseCharacterPack");
  assert.ok(settings.includes("const result = parseCharacterPack(text, { reservedIds: reservedPackIds });"), "导入必须把文本交给校验器");
  assert.ok(settings.includes("const imported = packEntryFromImport(text, Math.min(Number.MAX_SAFE_INTEGER, Math.max(Date.now(), newest + 1)));"), "校验后必须生成清单记录");
  assert.ok(settings.includes("const merged = addPackEntry(current, imported.entry);"), "校验后必须 addPackEntry");
  assert.ok(settings.includes("const fitted = fitPackList(merged);"), "写入前必须压缩到可写体积");
  assert.ok(settings.includes("await store.save(fitted.list);"), "记录必须写回 store");
  assert.ok(settings.includes("setPacks(fitted.list);"), "成功写入后必须更新受控 list");
  assert.ok(settings.includes("packEntryFromImport(text, Math.min(Number.MAX_SAFE_INTEGER, Math.max(Date.now(), newest + 1)))"), "校验时间由调用方传入，并在时钟回拨时钳到现有最新值之后");
  // 校验失败也要如实记录：问题码与校验器消息都进清单。
  assert.ok(settings.includes("clampIssues(errors.map(issue => ({ code: issue.code, message:"), "失败时保留校验器问题并在写入前夹取");
  assert.ok(settings.includes("result.errors"), "失败分支必须使用校验器返回的 errors");
  // 清单增删是纯函数；界面不自己拼 JSON 或改数组。
  assert.ok(settings.includes("removePackEntry(current, id)"), "移除必须走 removePackEntry");
  // 读不回来的清单必须能从界面恢复，而不是让用户去删 SQLite 键。
  assert.ok(settings.includes("store.reset()"), "恢复入口必须复用 stateStore.reset()");
  assert.ok(settings.includes("setPackStoreIssue(true)"), "失败时必须进入可见的恢复状态");
});

test("packStore.ts 保持纯逻辑：不读时钟 / 随机 / Tauri / 网络", () => {
  for (const pattern of ["Date.now", "new Date", "Math.random", "crypto.", "localStorage", "@tauri-apps", "fetch(", "invoke(", "http://", "https://", "eval("]) {
    assert.equal(store.includes(pattern), false, `packStore.ts 不应出现 ${pattern}`);
  }
  assert.ok(store.includes("export type PackEntry"), "必须导出 PackEntry 类型");
  assert.ok(store.includes("export type PackList"), "必须导出 PackList 类型");
  assert.ok(store.includes("export const PACK_LIST_LIMIT = 20;"), "上限必须是 20");
  for (const name of ["normalizePackList", "addPackEntry", "removePackEntry", "summarizePackList", "clampIssues", "fitPackList"]) {
    assert.ok(store.includes(`export function ${name}`), `缺少导出 ${name}`);
  }
  assert.ok(store.includes("export const PACK_ISSUE_LIMIT"), "问题条数上限必须导出");
});

test("角色包页没有新增依赖", () => {
  const pkg = JSON.parse(readFileSync(PACKAGE_PATH, "utf8"));
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}).sort(), ["@tauri-apps/api", "react", "react-dom"]);
  assert.deepEqual(
    Object.keys(pkg.devDependencies ?? {}).sort(),
    ["@tauri-apps/cli", "@types/react", "@types/react-dom", "@vitejs/plugin-react", "typescript", "vite"],
  );
});

test("新增文案已登记进 validateContent，且没有未登记的切换角色承诺", () => {
  const { issues, checked } = validateContent();
  assert.deepEqual(issues, []);
  assert.ok(checked >= 609, `packUiLines 应登记进 validateContent，当前只检查了 ${checked} 条`);
  assert.ok(packUiLines.importUnnamed.length > 0);
  assert.ok(packUiLines.importUnknown.length > 0);
  // 页面上出现的“切换角色”只允许是 disclaimer 里的否定说明。
  const allCopy = [panel, settings].join("\n");
  const matches = [...allCopy.matchAll(/切换角色/g)];
  assert.equal(matches.length, 0, "组件源码里不应出现字面量“切换角色”，只从 packUiLines 读取");
});
