# Little Tomato Agent Guide

Before changing this repository, read:

1. D:\Tomato\LTT\00-GPT-6交接说明.md
2. D:\Tomato\LTT\需求文档.md
3. D:\Tomato\LTT\技术路线.md
4. D:\Tomato\LTT\开发计划.md
5. D:\Tomato\LTT\测试与验收.md

The product decisions in those documents are already confirmed. Do not restart the discovery interview.

## Mandatory local environment rule

Do not install SDKs, package caches, dependencies, temporary build files, runtime test data, or compiler outputs on C:. Use D:\Coding.

Important paths:

- CARGO_HOME: D:\Coding\Rust\cargo
- RUSTUP_HOME: D:\Coding\Rust\rustup
- CARGO_TARGET_DIR: D:\Coding\Build\Cargo
- npm cache: D:\Coding\npm-cache
- npm global prefix: D:\Coding\npm-global
- node_modules target: D:\Coding\Packages\LittleTomato\node_modules
- TEMP/TMP: D:\Coding\Temp
- LITTLE_TOMATO_RUNTIME_DIR: D:\Coding\Runtime\LittleTomato

The existing Visual Studio Build Tools installation at D:\Microsoft Visual Studio\18\BuildTools predates this project. Use it, but do not move, modify, or uninstall it without explicit user approval.

## Working rules

- Inspect the running UI visually and iterate on it.
- Keep all user data local by default.
- Keep SQL and filesystem access in Rust.
- Preserve uncommitted user and agent changes.
- Do not commit or push unless explicitly requested.
- Run TypeScript, Rust formatting, Clippy, and relevant integration checks before handoff.
- Keep the app runnable after each development stage.

## 产品迭代工作流

- 项目级 skills 位于本仓库 `.dsh/skills/`（只随本仓库生效，不安装到用户全局）：
  - `little-tomato-iteration`：产品经理式自我迭代循环（复盘 → 选题 → 短规格 → 实现 → 验证 → 记录）。
  - `product-manager-toolkit`：RICE 优先级、PRD 模板与产品发现框架（MIT，来源见其 `SOURCE.md`）。
- 当用户说“继续迭代 / 下一版 / 优化一版”或要求项目自主决定下一步时，先加载 `little-tomato-iteration`；需要排序或写规格时再加载 `product-manager-toolkit`。
- 每轮结束都要写 `docs/` 日期记录并更新 `CHANGELOG.md`；未实机验收的环境要明确标注。
