# 2026-12-23 原创角色底稿生成记录

## 目标

按 [原创角色 AI 绘图提示词与交付规范](2026-12-23-original-art.md) 的提示词，用火山方舟 Doubao-Seedream-5.5 生成五位角色的 2048×2048 透明底标准站姿底稿，供后续选定、姿势差分与 Rive 接入。

## 产出

- 五位角色底稿：`art-source/{tomato,peach,sprout,cloud,cat}/base.png`
- 模型原始输出与额外候选：`D:\Coding\References\LittleTomato\2026-12-23-art\companions\<role>\{raw,candidates}\`（不进入仓库）
- 资产说明与来源记录：[art-source/README.md](../art-source/README.md)
- 160 px 剪影对比：[base-lineup.png](assets/original-art/base-lineup.png)
- 深色底边缘检查：[base-lineup-dark.png](assets/original-art/base-lineup-dark.png)

生成参数：`doubao-seedream-5-5-261028`，`2048x2048`，`transparent`，`png`，无水印。提示词为主提示词 + 文档通用负面提示词（`Strictly avoid:`）。

## 验证

- 五个文件均为 2048×2048 RGBA PNG，透明背景可用。
- 后处理后四边空白最小 253 px（约 12.4%），满足“四周至少 10% 空白”。
- 160 px 缩略下五个剪影可区分；深色底合成未见明显白边或灰雾。
- 头身比、眼睛风格、光源方向与描边语言在五位角色间基本一致；cat 采用站姿光滑质感方向，避免与其余角色的体积感脱节。
- 未运行应用测试：本轮没有改动 `src/`、`src-tauri/` 或构建配置，不需要 TypeScript/Rust 回归。

## 边界

- Ark 图片接口响应未返回 seed，无法记录 seed；已保留提示词、原始输出、生成日期与文件哈希。
- 本轮每位先出 1 张主底稿，未完成“每角色 4 张候选”的完整矩阵。
- 未生成 `pet/wave/stretch/sleeping/lifted` 姿势差分；底稿尚未选定，尚未替换应用内形象，也未转矢量分层或 Rive。
- 猫的候选 2（坐姿）不符合标准站姿要求，保留作记录但不作为交付。

## 下一步

1. 用户在五位底稿中确认方向（或指定重生成某位）。
2. 用选定底稿作为强身份参考图，按文档模板生成五种姿势差分。
3. 通过一致性检查后做透明边缘修整、分层矢量与 Rive 状态机接入。
