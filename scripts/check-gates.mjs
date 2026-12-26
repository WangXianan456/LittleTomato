#!/usr/bin/env node
/**
 * 夜间迭代的工程闸门（`npm run check:gates`）。
 *
 * 只做静态、无网、可重复的检查，防止“优化”悄悄破坏产品承诺：
 * 1. 本地优先：源码里不得出现 localStorage / fetch / WebSocket / 远程 URL / eval。
 * 2. 素材预算：`src/assets` 总体与单文件上限；`art-source` 只作画稿源，单独预算。
 * 3. 依赖白名单：运行时依赖仍是 React + Tauri API，没有新增第三方包。
 * 4. 文案登记：`validateContent()` 无问题，且登记总数不低于约定基线。
 * 5. 角色覆盖：25 位伙伴都有调色板，变量键齐全。
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const problems = [];
const notes = [];
const fail = message => problems.push(message);

function walk(directory) {
  let files = [];
  const visit = path => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const target = join(path, entry.name);
      if (entry.isDirectory()) visit(target);
      else files.push(target);
    }
  };
  try {
    visit(directory);
  } catch {
    return [];
  }
  return files;
}

function budget(label, files, { totalBytes, fileBytes }) {
  let total = 0;
  for (const file of files) {
    const size = statSync(file).size;
    total += size;
    if (size > fileBytes) fail(`${label}: ${file.replace(root + "\\", "")} 为 ${(size / 1048576).toFixed(2)} MB，超过单文件上限 ${(fileBytes / 1048576).toFixed(1)} MB`);
  }
  if (total > totalBytes) fail(`${label}: 合计 ${(total / 1048576).toFixed(1)} MB，超过预算 ${(totalBytes / 1048576).toFixed(1)} MB`);
  return total;
}

// 1. 本地优先（源码、样式、HTML 与 public 静态资源都算；目录缺失直接失败，
//    避免把 src/ 改名后闸门静默通过）
const srcDir = join(root, "src");
const tauriDir = join(root, "src-tauri", "src");
const publicDir = join(root, "public");
for (const [label, dir] of [["src", srcDir], ["src-tauri/src", tauriDir], ["public", publicDir]]) {
  if (!existsSync(dir)) fail(`目录缺失：${label}`);
}
const codeFiles = [
  ...walk(srcDir).filter(file => /\.(ts|tsx|css)$/.test(file) && !file.endsWith(".d.ts")),
  ...walk(tauriDir).filter(file => file.endsWith(".rs")),
  ...walk(publicDir),
  ...readdirSync(root).filter(name => name.endsWith(".html")).map(name => join(root, name)),
];
const forbidden = ["localStorage", "sessionStorage", "IndexedDB", "XMLHttpRequest", "WebSocket", "eval(", "fetch(", "http://", "https://", "@import url(http"];
for (const file of codeFiles) {
  // SVG 的 XML 命名空间（http://www.w3.org/...）不是网络请求，先剥掉再扫。
  const text = readFileSync(file, "utf8").replace(/http:\/\/www\.w3\.org\/[^"'\s]*/g, "");
  for (const pattern of forbidden) {
    if (text.includes(pattern)) fail(`本地优先：${file.replace(root + "\\", "")} 出现 ${pattern}`);
  }
}

// 2. 素材预算
const assets = walk(join(srcDir, "assets"));
const assetTotal = budget("src/assets", assets, { totalBytes: 8 * 1048576, fileBytes: 1.5 * 1048576 });
notes.push(`src/assets: ${assets.length} 个文件，合计 ${(assetTotal / 1048576).toFixed(2)} MB`);
const artSource = walk(join(root, "art-source"));
if (artSource.length > 0) {
  const artTotal = budget("art-source", artSource, { totalBytes: 30 * 1048576, fileBytes: 3 * 1048576 });
  notes.push(`art-source: ${artSource.length} 个画稿文件，合计 ${(artTotal / 1048576).toFixed(2)} MB（不入安装包）`);
}

const publicFiles = walk(publicDir);
if (publicFiles.length > 0) {
  const publicTotal = budget("public", publicFiles, { totalBytes: 4 * 1048576, fileBytes: 1048576 });
  notes.push(`public: ${publicFiles.length} 个静态文件，合计 ${(publicTotal / 1048576).toFixed(2)} MB`);
}

// 3. 依赖白名单
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const expectedRuntime = ["@tauri-apps/api", "react", "react-dom"];
const runtime = Object.keys(pkg.dependencies ?? {}).sort();
if (JSON.stringify(runtime) !== JSON.stringify(expectedRuntime)) fail(`依赖白名单：运行时依赖为 ${runtime.join(", ")}，期望 ${expectedRuntime.join(", ")}`);
const expectedDev = ["@tauri-apps/cli", "@types/react", "@types/react-dom", "@vitejs/plugin-react", "typescript", "vite"];
const dev = Object.keys(pkg.devDependencies ?? {}).sort();
if (JSON.stringify(dev) !== JSON.stringify(expectedDev)) fail(`依赖白名单：开发依赖为 ${dev.join(", ")}，期望 ${expectedDev.join(", ")}`);

// 4. 文案登记
const importSource = relativePath => import(pathToFileURL(join(root, relativePath)).href);
const lines = await importSource("src/lines.ts");
const validation = lines.validateContent();
if (validation.issues.length > 0) fail(`文案：validateContent 报告 ${validation.issues.length} 个问题，首个是 ${validation.issues[0].where}：${validation.issues[0].problem}`);
const registered = 556;
if (validation.checked < registered) fail(`文案：只登记了 ${validation.checked} 条，低于基线 ${registered}（新增文案要同步登记并更新本脚本与测试基线）`);
notes.push(`文案：${validation.checked} 条登记，0 个问题`);

// 5. 角色覆盖
const characters = await importSource("src/characters.ts");
const palette = await importSource("src/characterPalette.ts");
for (const character of characters.characters) {
  const colors = palette.characterPalette(character.id);
  const vars = palette.paletteVars(character.id);
  for (const key of ["accent", "glow", "shadow"]) {
    if (typeof colors[key] !== "string" || !colors[key]) fail(`调色板：${character.id} 缺少 ${key}`);
  }
  for (const key of ["--character-accent", "--character-glow", "--character-shadow"]) {
    if (typeof vars[key] !== "string") fail(`调色板：${character.id} 的 ${key} 变量缺失`);
  }
}
notes.push(`角色：${characters.characters.length} 位伙伴全部具备调色板变量`);

for (const note of notes) console.log(`· ${note}`);
if (problems.length > 0) {
  console.error(`\n工程闸门失败（${problems.length} 项）：`);
  for (const problem of problems) console.error(`  ✖ ${problem}`);
  process.exit(1);
}
console.log("\n工程闸门通过。");
