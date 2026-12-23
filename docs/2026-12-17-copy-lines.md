# 2026-12-17 台词表与长度契约

承接 [dsh-pet 拆解](2026-12-17-dsh-pet-study.md) 的 P2 纯增量项。原来桌宠说的话散在四个文件里：`interactions.ts` 的 15×3 互动台词、`reminder.ts` 的提醒模板、`timer.ts` 的恢复提示、`App.tsx` 的气泡文案。现在收进一份内容表，并加上统一的长度与安全校验。

## 实现

新增 `src/lines.ts`：

- `interactionLines`：15 位角色 × 摸摸/打招呼/伸懒腰；
- `reminderTemplates` / `followUpReminderTemplates`：首次与追加提醒的模板；
- `recoveryLines`：锁屏、休眠、断连、卡顿与默认恢复提示；
- `speechLines`：出错、专注完成、休息完成、专注中、休息中的气泡；
- `MAX_LINE_CHARS = 40`，`lineLength()` 按码点计数（emoji 算一个字符）；
- `validateLine()`：空串、超长、HTML 标签、控制字符（含换行/制表符）各给出可读错误；
- `expandTemplates()`：把模板表展开成具体台词，供测试与审计使用。

`interactions.ts`、`reminder.ts`、`timer.ts`、`App.tsx` 改为从 `lines.ts` 取文案，对外函数（`interactionMessage`、`reminderMessage`、`recoveryMessage`）的签名与行为不变。注意相对导入带 `.ts` 扩展名，因为测试用 Node 直接加载 TS 源码，而 `tsconfig` 已开启 `allowImportingTsExtensions`。

Rust 侧的通知正文本来就各有一个长度测试（`strategy_stays_soundless_and_gentle`），本轮保持不动。

## 验证

- `npm test` **27/27**，新增 `tests/lines.test.mjs` 5 项：所有角色/互动台词通过校验；互动表没有缺失或多余的角色键；两套提醒模板在 15 个角色名（含最长的 `Hello Kitty`）下都 ≤40 字；恢复与气泡文案通过校验；校验器拒绝空串、非字符串、41 字、HTML 与控制字符，且 40 个 emoji 恰好通过。
- `npm run check` 通过。

## 边界

- 台词仍是硬编码中文，没有 i18n；这是与 dsh-pet 一致的取舍——它的设置页有 8 种语言，但宠物台词本身只有中文。
- 没有做「近期不重复」的台词去重；互动表是固定一条，提醒文案首次与追加各一套。
- 校验只在测试里执行，运行时不做拦截：文案是编译进产物的静态资源，没有外部输入路径。若以后支持自定义角色/台词，再把 `validateLine` 接到加载流程。
