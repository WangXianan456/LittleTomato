# 2026-12-27 夜间自主迭代计划

> 目标：在 2026-12-27 10:00（Asia/Shanghai）前，把 12-25 的 W1 纯逻辑接成用户可感知的闭环，并继续美化原创角色、补齐性能与无障碍。分支：`night/2026-12-27`（起点 `gaint/wave1` + 12-23 原创角色美术导入）。

## 起点整合（已完成）

- `gaint/wave1`（12-25 八项 W1 内核）与 `D:\Tomato\LittleTomato` 工作区未提交的 12-23 美术工作（十位原创伙伴、九位 IP 图层清晰化、新应用图标）合并到 `night/2026-12-27`。
- 冲突只有文案计数：`tests/lines.test.mjs` 的登记总数从 240 基线改为显式 `REGISTERED_CONTENT_ENTRIES`；新增 `onboardingUiLines`、`growthUiLines`、`ambientUiLines` 三张表并登记进 `validateContent()`（417 条）。
- 基线：`npm run check`、`npm test`（192/192）、`npm run check:lines`、`npm run build` 全绿。

## 波次

| 波次 | 时间窗 | 内容 | 出口条件 |
|---|---|---|---|
| W-A 接线内核 | 00:00–02:00 | Rust `state_get/state_set` 持久化命令；成长面板；休息仪式面板；首次引导面板；三态陪伴/环境反应适配层；渲染计划适配层；lead 集成 `App.tsx` / `SettingsPanel.tsx` | tsc + 全部 node:test + check:lines + vite build 全绿，独立评审无必须修复项 |
| W-B 角色美术 | 02:00–04:00 | 十位原创角色动作/表情差分（Seedream 图生图，统一画风、透明底）与接入；五位 CSS 原创伙伴的美化；角色卡与伙伴小屋的观感 | 立绘尺寸/透明边缘/命名可审计，构建通过，实机截图证据 |
| W-C 体验闭环 | 04:00–06:00 | 成长事件真实落库（专注/休息完成、幂等）；首个专注庆祝；休息后温和回到专注；环境反应真实触发；统计与成长联动 | 真实运行闭环（可重复观察、不重复计数） |
| W-D 质量与无障碍 | 06:00–08:00 | 键盘可达/焦点/读屏、reduced-motion、文案一致性、渲染调度接线与占用实测、工程闸门（素材体积/依赖检查） | 自动化检查 + 实测数据记录 |
| W-E 收尾 | 08:00–09:40 | 独立评审、修复、全量验证、文档与 CHANGELOG、合并 `main`、最终报告 | 全绿、文档一致、报告 |

## 规则

- 每波由多个子代理在互不重叠的文件范围并行实现；集成点（`src/App.tsx`、`src/SettingsPanel.tsx`、`src/lines.ts`）只由 lead 或单一指定代理改写。
- 用户可见文案只能来自 `src/lines.ts` 已登记的表；新增文案必须同时更新 `REGISTERED_CONTENT_ENTRIES`。
- 每波结束：`npm run check`、`npm test`、`npm run check:lines`、`npm run build` 全绿后提交；Rust 改动额外跑 `cargo test` / `cargo fmt --check` / `cargo clippy -D warnings`。
- 不引入第三方依赖；不破坏 Project 本地优先与“不打扰/不惩罚”两条产品不变量；不实机验收的项要在记录里写“未验收”。

## 进度（2026-12-27 02:00 更新，第二轮事实补充）

下表只记录可核对的事实；出口条件没有真正满足的波次按“部分完成”记，未实测的项不写成完成。

| 波次 | 状态 | 实际结果 |
|---|---|---|
| 起点整合 | 完成 | `19e179d`；文案总数改为显式常量 `REGISTERED_CONTENT_ENTRIES`（起点 417，加入庆祝文案后 422）。 |
| W-A 接线内核 | 完成（界面目视未验收） | 提交 `aa263fa`、`ca81fcb`、`07f6b2c`、`1802efa`、`8288978`；尾段时点 `tsc`、`npm test` 365/365（`a946d6c` 后 392/392）、`check:lines` 427 条、`cargo test` 70 项、`build` 全绿。三个隔离运行目录各复验一次：成长 25 / 精力 55 / 完成专注 1 / 去重 1 条，重启后累计不变；`onboarding.state` 的 launches 递增（3/3/2）；`ui.ambient` 记录 `time_of_day_late_night:2026-12-27`。记录见 [W-A](2026-12-27-night-wave-a.md)。 |
| W-B 角色美术 | 部分完成 | 提交 `f476cfe`；25 位调色板与光效、脚边成长装饰、庆祝浮层、设置页打磨、`check:gates` 完成。**未完成**原计划里的十位原创角色动作/表情差分与实机截图：外部图像生成接口鉴权失败（401），本轮没有新增素材，视觉改动全部是 CSS 与内联 SVG。尾段补：debug 构建 idle 实测（启动到窗口 784 ms；可见待机 0.21% 单核 CPU / 82.2 MB；settle 后 0.16% / 82.2 MB，单机单屏、非 release）与无头二次拍摄 v2（气泡让位、精力条语义、装饰上提 +7px）。记录见 [W-B](2026-12-27-night-wave-b.md)。 |
| W-C 体验闭环 | 部分完成 | 成长事件按 `timer_history` 幂等落库、首个专注与阶段升级庆祝、环境反应真实触发（`ui.ambient` 记录了深夜反应）已验证；“休息后温和回到专注”未做专门验收；统计-成长联动已随 `8a37708` 提交（`src/growthStats.ts`、`src/GrowthStatsCard.tsx`）。 |
| W-D 质量与无障碍 | 完成（真实窗口与读屏未验收） | reduced-motion 接线、焦点环、文案登记（427）、渲染计划与按需轮询接线、工程闸门完成；独立只读审计的 10 条无障碍问题已全部修复（`280107d`）；idle 占用已在 debug 构建实测（数字见 W-B）；对比度已按 CSS 取值实算（深色强调按钮 2.09:1 → 7.08:1、次要文字 4.32:1 → 6.38:1、焦点环 4.97:1 / 8.96:1），但**真实 WebView2 窗口与读屏软件未验收**。 |
| W-E 收尾 | 进行中 | 本波两份夜间记录（W-A / W-B）第二轮事实补充完成（a11y、idle 实测、三次端到端复验、二次拍摄、新模块与测试数字），`CHANGELOG` / `README` 同步；`235ce08` 新增按需轮询 / 心情滤镜 / 恢复期测试（365/365），`a946d6c` 把引导门禁与成长同步抽成纯模块（+27 项，392/392）；`cargo test` 70、`check:lines` 427、`check:gates`、`build` 全绿；独立评审复跑、合并 `main` 与最终报告未做。 |

## 进度（2026-12-27 02:40 更新：1.5.0 已发布）

- 最终独立评审提出 1 条阻断级问题（成长去重上限 200 条与 7 天回看窗口冲突，重度用户会重复计入成长/精力）与 8 条建议；阻断项及高优先级建议已修复（`7fb6c52`）：裁剪上限不小于窗口内记录数、持久化错误按 store 独立上报、庆祝自动消失不再抢焦点、引导被压制后可重出、`stateStore.reload()` 加代际号、工程闸门补 CSS/HTML/public 扫描与目录存在性检查、角色计数改为派生。
- 修复后回归：`npm test` 394/394、`check:lines` 428、`check:gates` 通过、`cargo test` 70 项、`cargo fmt`/`clippy -D warnings` 通过、`tauri build --debug` 通过。
- 版本号升至 `1.5.0`（`package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` 与两个 lock 同步），发布记录见 [1.5.0](2026-12-27-release-1.5.0.md)。
- 最终 1.5.0 真实构建 idle 样本：启动到窗口 730 ms，可见待机 0.31% 单核 / 82.1 MB，settle 后 0.26% / 82.1 MB（证据 `idle-20261227-022339.json`）。
- 本地 `main` 已快进到同一提交；`night/2026-12-27` 分支与 `v1.5.0` 标签已推送到 origin；远程 `main` 等待工程负责人验收后合并。
- 跟踪到 1.5.1 候选：无障碍建议级打磨、桌宠窗口文案表迁移、剩余视觉状态补拍；美术差分仍受图像生成通道 401 阻塞。

## 进度（2026-12-27 04:05 更新：1.5.1 已发布）

- **1.5.1 变化**：桌宠窗口文案全部迁入 `petWindowLines`（文案 428 → 567，`tests/appCopy.test.mjs` 锁“无硬编码 + 逐字一致”）；庆祝浮层 live region 只含标题/正文；设置导航补完整 tabs 键盘模型（roving tabindex + 方向键/Home/End）；新增“关于”卡（本地版本号，无网络）；仪式完成态绿色进度条、reduced-motion 淡入 `!important` 修正、仪式打开时气泡让位（`:has()` 与属性回退拆开）、统计长时长不拆行；新增 `tests/render.test.mjs`（10 个 SSR 渲染用例）与 `scripts/soak-idle.ps1`。
- **回归**：`npm test` **424/424**、文案 567、`check:gates` 通过、`cargo test` 70 项、`cargo fmt`/`clippy -D warnings` 通过、`tauri build --debug` 通过。
- **空闲浸泡（45 分钟，1.5.1 debug 构建）**：工作集 88.4 → 85.3 MB（增长 −3.1 MB、峰值 88.9 MB），平均单核 CPU 0.09%、峰值 0.29%（证据 `soak-20261227-031646.json`）。
- **评审**：1.5.0 之后的增量经过独立只读终审；必须修复 2 条（reduced-motion 淡入在真机被 `!important` 覆盖、发布文档文案基线数字错误）与 2 条追加测试守护已修复（`688c07c`）。
- 发布记录见 [1.5.1](2026-12-27-release-1.5.1.md)；分支与标签推送状态见该文件 §7。
