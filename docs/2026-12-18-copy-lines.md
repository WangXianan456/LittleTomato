# 2026-12-18 文案表与校验器补充

承接 [台词表与长度契约](2026-12-17-copy-lines.md)。上一轮把互动、提醒、恢复与气泡文案收进了 `lines.ts`，这一轮补齐剩下的宠物文案，并把校验做成可单独运行的命令。

## 补充内容

- **角色文案**：15 位角色的 `greeting` / `reply` 从 `characters.ts` 移入 `lines.ts` 的 `characterLines`；`characters.ts` 只保留 id、显示名与副标题。App 改从 `characterLines` 取问候语，显示行为不变。
- **提醒动作标签**：`休息`、`专注`、`延后`、`跳过休息`、`知道了` 收进 `reminderActionLines`，`reminderActions()` 改为引用；按钮文字不变。
- **延后文案**：`还有 N 分钟` 与 `马上提醒你` 收进 `snoozeLines`，`snoozeSummary()` 改为引用。
- **角色名与副标题**：也纳入校验（角色名按短文案 12 字上限，副标题按长句 40 字上限）。

## 校验器

`src/lines.ts` 新增：

- `MAX_SHORT_CHARS = 12`（按钮/动作标签），`MAX_LINE_CHARS = 40`（长句）；
- `validateLine(line, max?)`：新增「首尾不要留空白」检查；原有空串、超长、HTML 标签、控制字符检查保留；
- `validateContent()`：遍历所有表，展开两套提醒模板 × 15 个角色名，检查延后文案的多个数值，并核对**角色覆盖**——每位角色都必须有问候/回复与互动台词，且不能出现角色表里没有的 id；返回 `{ issues, checked }`。

新增 `scripts/check-lines.mjs` 与 `npm run check:lines`：校验通过时输出 `Content table OK: N entries checked.`，否则逐条列出 `where: problem` 并以退出码 1 结束。

## 验证

- `npm run check:lines`：`Content table OK: 216 entries checked.`
- `npm test`：**30/30**（原 27 项 + 角色文案、动作标签/延后文案、`validateContent` 共 3 项；校验器用例里增加了首尾空白与 12 字上限）
- `npm run check`、`npm run build`、`npm run tauri build -- --debug --no-bundle`：通过
- `cargo test` 42/42、`cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`：通过
- 实机回归：`smoke-reminder.ps1` 29/29；拖拽/抛掷探针窗口从 `1608,600` 落到 `273,612` 并写入数据库

## 边界

- `src-tauri/src/reminder.rs` 里的 Windows 通知标题与正文仍是 Rust 侧独立文案（有本侧的长度测试），没有与 TS 表共享来源；跨语言共享需要引入一份 JSON 内容文件，本轮未做。
- 台词仍是硬编码中文，没有 i18n；没有运行时校验，校验只在测试与 `check:lines` 命令中执行。
- 没有做台词去重或近期不重复策略。
