# 2026-12-20 项目级产品经理 skills 与自我迭代

## 安装内容

全部位于仓库内 `LittleTomato\.dsh\skills\`，只随本仓库生效，**没有写入用户级 DSH profile 或全局 skills 目录**。

### `product-manager-toolkit`

- 来源：[alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills) 的 `product-team/skills/product-manager-toolkit`，commit `40b19f35dbeb989f87fae219f700cbc7af635a61`（同时记录在安装目录的 `SOURCE.md`）。
- 许可：MIT；`LICENSE` 与 `SOURCE.md` 随目录保留。
- 内容：RICE 优先级排序、客户访谈分析、PRD 模板与产品发现框架；脚本为 Python 标准库实现。
- 触发：询问“下一步做什么/优先级/PRD/用户访谈”时由模型加载，或直接点名 `product-manager-toolkit`。

### `little-tomato-iteration`

- 本项目自建的项目级迭代编排 skill，描述见 `SKILL.md`。
- 流程：复盘（读 AGENTS.md、LTT 文档、git 状态、最近 docs/CHANGELOG）→ 用 RICE 只选一个可验收迭代 → 写短规格 → 实现 → 跑项目验证（`npm test`、`npm run check`、`npm run check:lines`、Rust 测试/格式/Clippy、Tauri 构建与相关实机脚本）→ 更新 `docs/` 日期记录、`CHANGELOG.md` 与路线图。
- 触发：用户说“继续迭代 / 下一版 / 优化一版”，或要求项目自主决定下一步时，只要会话工作目录在 `D:\Tomato\LittleTomato` 或本工作区 `D:\Tomato`，skill 目录就会被 DSH 本地 provider 发现（rank 100 `project-dsh`）。

## 工作区接入

- 本会话的工作目录是 `D:\Tomato`（`LittleTomato` 的上一级），DSH 的项目根按最近的 `.git` 计算，因此 `D:\Tomato\.dsh\skills` 需要一个入口。
- 已创建目录联接：`D:\Tomato\.dsh\skills` → `D:\Tomato\LittleTomato\.dsh\skills`，真实文件只在仓库里，避免两份拷贝漂移。
- `LittleTomato\AGENTS.md` 新增了“产品迭代工作流”一节，要求后续代理在“继续迭代 / 下一版”时加载 `little-tomato-iteration`，需要排序或规格时加载 `product-manager-toolkit`。

## 验证

- 本会话的技能目录已经出现 `little-tomato-iteration` 与 `product-manager-toolkit`。
- 实际用 `skill` 工具加载过两个 skill：`little-tomato-iteration` 基目录为 `D:\Tomato\.dsh\skills\little-tomato-iteration`，`product-manager-toolkit` 基目录为 `D:\Tomato\.dsh\skills\product-manager-toolkit`。
- 未修改 DSH 用户 profile，未安装任何 DSH 插件；`skills-lock.json` 保持原样（它是之前 `skills` CLI 留下的空锁文件，与 DSH 本地发现无关）。

## 边界

- skill 是工作流指令，不会自动在后台运行；需要用户发起会话并说“继续迭代”，或另外显式设置定时任务/目标。本轮没有创建定时任务。
- `product-manager-toolkit` 的 Python 脚本需要时可调用，但不属于应用运行时依赖；本轮未执行它们。
- 该 skill 目录目前是未提交的新文件；是否纳入仓库版本控制由用户决定。
