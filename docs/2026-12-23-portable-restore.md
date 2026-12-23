# 2026-12-23 任意导出文件恢复

## 为什么是这一项

上一版“手动导出与恢复”明确把“从任意路径选择备份文件恢复”留作范围外：用户能把备份带走，却不能从带走的位置选回来，数据安全闭环仍差最后一步。

本轮用相对 RICE 粗排（触达/投入采用本轮相对量，投入 1 为小、3 为中，不代表人月）：

| 候选 | 触达 | 影响 | 信心 | 投入 | RICE |
|---|---:|---:|---:|---:|---:|
| 任意导出文件恢复 | 8 | 2 | 0.9 | 1 | 14.4 |
| GitHub Actions 工程闸门 | 10 | 1 | 0.9 | 1 | 9.0 |
| 首次启动引导 | 10 | 2 | 0.8 | 3 | 5.3 |
| 损坏数据库安全模式 | 4 | 3 | 0.8 | 3 | 3.2 |

只选择“任意导出文件恢复”。它承接已有半成品，能复用现有校验与回滚链路，并可在本轮做真实 Windows 界面验收。

## 短规格

- **问题**：备份导出到桌面、U 盘或其他目录后，设置页只列应用备份目录里的文件；用户无法从任意导出位置恢复。
- **范围内**：
  - 在“设置 → 数据”增加原生文件选择入口，取消选择不修改数据；
  - 对用户选择的 `.sqlite3` 与同名 `.json` 清单重新校验路径、文件大小、SHA-256、SQLite 完整性和 schema 兼容性；
  - 展示备份时间、版本、来源与说明，继续沿用两步确认；
  - 确认时再次校验，恢复前创建安全备份，失败沿用自动回滚；
  - 保留原有备份目录列表恢复路径。
- **范围外**：损坏数据库安全模式、恢复出厂、备份加密、无清单 SQLite 导入、云同步。
- **验收标准**：
  1. 有效的外部导出文件可选中、预览并经两步确认恢复，设置内容回到备份时状态；
  2. 文件与同名清单一起改名后仍可恢复，不依赖原始绝对路径；
  3. 缺少清单、哈希不符、schema 过新、路径指向当前数据库时，在改动当前数据前拒绝；
  4. 恢复成功后存在 `before-restore` 安全备份，原备份目录恢复无回归；
  5. 自动测试与真实 Windows UIA/原生文件对话框链路通过，证据留在独立运行目录。

## 本轮验证命令

```powershell
. .\scripts\dev-env.ps1
npm test
npm run check
npm run check:lines
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run tauri build -- --debug --no-bundle
.\scripts\smoke-backup-export.ps1
.\scripts\smoke-backup-restore.ps1
```

实机部分扩展了导出脚本，覆盖“导出 → 外部改名 → 修改当前设置 → 原生打开对话框取消/重选 → 两步确认 → 数据恢复”。

## 实现

- `file_dialog.rs` 新增 Windows `GetOpenFileNameW` 打开对话框，要求路径与文件真实存在；取消返回 `None`。
- `backup.rs` 新增外部备份预览与恢复：
  - 规范化路径，只接受非空 `.sqlite3` 普通文件，最大 512 MB；JSON 清单最大 1 MB；
  - 拒绝直接指向当前数据库的文件；
  - 校验同名清单、SHA-256、SQLite `integrity_check`、实际/清单 schema 一致性与当前程序兼容性；
  - 不要求清单里的原始文件名与当前文件名相同，因此数据库和同名清单可以一起改名；
  - 预览后、真正恢复前会完整重新校验，再复用原恢复的 `before-restore` 安全备份与失败回滚路径。
- `commands.rs` 新增 `inspect_external_backup`、`restore_external_backup`，本地列表恢复和外部文件恢复共用计时、提醒、设置的重载与界面通知逻辑。
- `BackupPanel.tsx` 新增“从文件恢复…”入口，展示时间、版本、来源、说明和所选路径，保留两步确认；仅显示时去掉 Windows 规范化路径的 `\\?\` 前缀，实际恢复仍使用完整路径。
- 调试构建增加 `LITTLE_TOMATO_OPEN_SETTINGS_FOR_TEST` 测试钩子，由 Tauri 自己显示隔离设置窗口，避免脚本直接操作隐藏窗口导致 UIA 读不到内容；release 构建不包含该钩子。

## 验证

- `npm test`：**38/38**；`npm run check`、`npm run check:lines`（217 项）、`npm run build` 通过。
- `cargo test`：**62/62**，新增两项覆盖：
  - 外部导出文件与清单一并改名后恢复，当前数据进入安全备份；
  - 当前数据库、缺少清单、哈希错误、schema 过新均在写入前拒绝，当前设置和备份数量不变。
- `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`、`npm run tauri build -- --debug --no-bundle` 通过。
- `scripts/smoke-backup-export.ps1`：导出、SHA-256、外部改名、取消选择不改数据、重新选择、两步确认、外部恢复与安全备份全部通过，输出 `EXPORT UI PROBE PASSED` 和 `PORTABLE RESTORE UI PROBE PASSED`。
- `scripts/smoke-backup-restore.ps1`：原应用备份列表恢复回归通过，输出 `RESTORE UI PROBE PASSED`。
- 最终实机证据：
  - 外部恢复：`D:\Coding\Runtime\LittleTomato-export-ui-8e964b2b01cb4799a13fae4cbc11a622`
  - 确认框截图：`D:\Coding\Runtime\LittleTomato-export-ui-8e964b2b01cb4799a13fae4cbc11a622\portable-restore-preview.png`
  - 原列表恢复：`D:\Coding\Runtime\LittleTomato-restore-ui-b82188f2196841ef8b6f37564abc44a1`
- CUA 应用观察授权曾超时，未重试或绕过；最终由 smoke 脚本只捕获自己的测试窗口，并实际读取截图确认了弹窗布局、元数据、路径换行和按钮状态。

## 边界与下一步

- 只恢复带同名 JSON 清单的小番茄导出文件，不导入无清单的任意 SQLite 数据库。
- 外部源文件不会被复制进应用备份列表；恢复前当前数据的安全备份仍保存在应用备份目录。
- 本轮没有制作 NSIS/便携发布包，也没有 commit、push 或上传 GitHub Releases。
- 下一轮产品候选仍优先“损坏数据库安全模式”；GitHub 同步需用户明确授权后单独整理提交与推送。
