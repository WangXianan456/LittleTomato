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

## 进度（2026-12-27 01:10 更新）

下表只记录可核对的事实；出口条件没有真正满足的波次按“部分完成”记，未实测的项不写成完成。

| 波次 | 状态 | 实际结果 |
|---|---|---|
| 起点整合 | 完成 | `19e179d`；文案总数改为显式常量 `REGISTERED_CONTENT_ENTRIES`（起点 417，加入庆祝文案后 422）。 |
| W-A 接线内核 | 完成（界面目视未验收） | 提交 `aa263fa`、`ca81fcb`、`07f6b2c`、`1802efa`、`8288978`；`tsc`、`npm test` 332/332（提交时点；写作时含并行开发改动为 341/341）、`check:lines` 422 条、`cargo test` 67 项、`build` 全绿。隔离运行目录中的真实应用写回 `growth.state` / `onboarding.state` / `ui.ambient` 三份状态，重复启动不重复计数。记录见 [W-A](2026-12-27-night-wave-a.md)。 |
| W-B 角色美术 | 部分完成 | 提交 `f476cfe`；25 位调色板与光效、脚边成长装饰、庆祝浮层、设置页打磨、`check:gates` 与 `measure-idle` 脚本完成。**未完成**原计划里的十位原创角色动作/表情差分与实机截图：外部图像生成接口鉴权失败（401），本轮没有新增素材，视觉改动全部是 CSS 与内联 SVG。记录见 [W-B](2026-12-27-night-wave-b.md)。 |
| W-C 体验闭环 | 部分完成 | 成长事件按 `timer_history` 幂等落库、首个专注与阶段升级庆祝、环境反应真实触发（`ui.ambient` 记录了深夜反应）已验证；“休息后温和回到专注”未做专门验收；统计-成长联动在写作时仍是工作区未提交改动（`src/growthStats.ts`、`src/GrowthStatsCard.tsx`），未纳入 W-A / W-B 记录。 |
| W-D 质量与无障碍 | 部分完成 | reduced-motion 接线、焦点环、文案登记、渲染计划接线（隐藏或空闲 60 秒后停循环动画）、工程闸门完成；**idle 占用测量脚本尚未在最终产物上运行，无实测数字**。 |
| W-E 收尾 | 进行中 | 本波两份夜间记录（W-A / W-B）与 `CHANGELOG` / `README` 更新完成；独立评审复跑、合并 `main` 与最终报告未做。 |
