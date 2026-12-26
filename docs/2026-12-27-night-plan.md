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
