---
name: little-tomato-iteration
description: 小番茄项目的产品经理式自我迭代循环。用于用户说“继续迭代”“下一版”“优化一版”或需要项目自主决定下一步时：复盘产品文档与当前实现，用 RICE 选出一个最高价值且可验收的迭代，完成实现、验证与进度记录，让下一次迭代能接着走。
---

# 小番茄自我迭代

把这个仓库当作一个持续演进的产品：**每轮只交付一个连贯、可验收、可回滚的迭代**，并把它写回项目记录，下一次能从记录接上。

本 skill 只属于 `D:\Tomato\LittleTomato`。产品经理方法论来自同目录的 `product-manager-toolkit`（MIT）。

## 开始前

1. 在 `D:\Tomato\LittleTomato` 下先读 `AGENTS.md`。
2. 读 `D:\Tomato\LTT` 的交接与计划文档（先读 `00-GPT-6交接说明.md`，再按需要读 `需求文档.md`、`技术路线.md`、`开发计划.md`、`测试与验收.md`）。产品决策已确认，**不要重新做需求访谈**。
3. 看当前状态：`git status --short --branch`、`git log --oneline -8`、最新几份 `docs/*.md`、`CHANGELOG.md`、`README.md`。
4. 需要排序或写规格时，通过 `skill` 工具加载 `product-manager-toolkit`，按需读它的 `references/frameworks.md`、`references/prd_templates.md`。
5. 产品边界：Windows 桌面、Tauri 2 + React + Rust + SQLite、离线、无账户/云同步/遥测/在线自由 AI、默认温柔且可跳过。

## 每轮循环

### 1. 复盘

- 最近一轮完成了什么？哪些是“已实现未实机验收”？哪些是文档里的下一步？
- 候选来源优先级：真实体验缺陷 > 未完成的半成品 > 已排好路线的下一批 > 新想法。
- 可参考 `docs/2026-12-17-dsh-pet-study.md` 末尾的“吸收路线”和 `D:\Tomato\LTT\开发计划.md` 的阶段状态。

### 2. 选一个

用 RICE（触达 × 影响 × 信心 ÷ 投入）或“用户价值 × 可行性 × 风险”给 3–5 个候选排序，**只选一个**。优先满足：

- 能在当前会话内完成并验证；
- 对用户可感知，或为后续能力真正去掉一个障碍；
- 不破坏现有功能，不引入新平台或外部服务。

不要同时开多个互不相关的方向；发现无关缺陷时记到“下一步”，除非它会阻断本轮验收或损坏数据。

### 3. 写短规格

在动手前用几句话写清（可放在进度记录开头，不必单独建文档）：

- 问题是什么、谁在什么场景下遇到；
- 范围内 / 范围外；
- 验收标准（可测试的行为，而非口号）；
- 本轮要跑的验证命令。

### 4. 实现

- 遵循 `AGENTS.md` 的本地环境规则（D 盘、`node_modules` 目录联接、不要动 Visual Studio Build Tools）。
- SQL 与文件系统访问留在 Rust 一侧；前端只做界面和纯逻辑。
- 保护未提交改动；**不要 commit / push / 发布**，除非用户明确要求。
- 保持应用可运行；每完成一个小步就能构建或回退。

### 5. 验证

按改动运行相关命令（PowerShell，先加载环境）：

```powershell
cd D:\Tomato\LittleTomato
. .\scripts\dev-env.ps1
npm test
npm run check
npm run check:lines
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --check --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run tauri build -- --debug --no-bundle
```

- 涉及 Windows 原生窗口、托盘、提醒、拖拽时，运行相关的实机脚本（`scripts/smoke-reminder.ps1` 或 `scripts/smoke-windows.ps1`），证据留在 `D:\Coding\Runtime\LittleTomato-*`。
- 涉及备份/数据库写入路径时，额外运行 `scripts/smoke-backup.ps1`（检查备份文件、JSON 清单、SHA-256、完整性与同日去重）；涉及导出/恢复界面时再运行 `scripts/smoke-backup-export.ps1` 与 `scripts/smoke-backup-restore.ps1`。
- 涉及统计页时运行 `scripts/smoke-stats.ps1`；涉及空闲打盹/全屏自动隐藏时运行 `scripts/smoke-presence.ps1`。
- **不要用 `cargo build` 的产物做实机测试**：它连 `devUrl`（localhost:1420），前端不会加载。必须用 `npm run tauri build -- --debug --no-bundle` 的产物。
- 如果当前环境无法完成某项 UI 实测（例如远程桌面取不到光标、截屏失败），在记录里明确写“未验收”及原因，不要写成通过。

### 6. 记录

- 新增 `docs/YYYY-MM-DD-<slug>.md`：实现内容、自动验证结果、实机证据路径、边界与未验收项、下一步。
- 更新 `CHANGELOG.md` 的“未发布”段落；必要时更新 `README.md`。
- 如果这次迭代改变了路线图状态，同步更新对应文档（例如拆解文档里的优先级表）。

### 7. 收束

向用户报告：本轮改了什么、验证与证据、未验收边界、建议的下一轮。只有用户明确要求持续推进时，才开启下一轮（可用 `goal` 保持目标，但不要无休止改范围）。

## 选题参考（尚未完成的方向）

- 工程闸门：CI、素材白名单/体积上限、依赖环检查。
- 睡眠 / 免打扰作为一等状态（所有交互回固定台词）。
- 首次启动引导、性格与更多台词（在已有台词表与校验器上扩展）。
- 数据安全：定期备份（保留最近 7 份）、导出/恢复已落地；还剩损坏数据库安全模式、从任意导出文件恢复。
- 多屏/高 DPI、真实锁屏与硬件睡眠的实机验收；发布前补齐。

## 禁止

- 不要引入云同步、在线 AI、账户、遥测、插件商城或其他首版外功能。
- 不要为了填满一轮顺手重构无关模块。
- 不要覆盖用户或上一轮代理未提交的改动；不要 commit/push。
- 不要用“代码看起来正确”代替证据；没有实测的环境必须写“未验收”。
