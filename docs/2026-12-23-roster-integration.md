# 2026-12-23 伙伴接入与 IP 素材优化记录

## 目标

1. 把十位原创伙伴（`spark`…`honey`）加入伙伴小屋，和原有五位原创伙伴、十位卡通伙伴并列。
2. 对原本的 IP 角色做“在原图上的简单二创优化”，原图先备份到素材库，再把优化版用起来。

## 1. 十位原创伙伴接入

- 角色表：`src/characters.ts` 新增十个 ID、名称、副标题；`artIds` 标记整张立绘渲染的十位。
- 台词：`src/lines.ts` 补齐问候、回复和 `pet/wave/stretch` 三条互动，长度仍受既有契约约束。
- 渲染：新增 `src/RasterCharacter.tsx`、`src/artSources.ts`、`src/artCharacters.css`；`PetFeatures` 优先把 `artIds` 交给整张立绘渲染，原有五位 CSS、十位卡通纸偶/SVG 路径不变。
- 资源：`src/assets/characters-art/<id>.png`，由 2048 底稿缩到 512px，透明通道保留。
- 设置：伙伴小屋改为“全部 · 25 / 原创伙伴 · 15 / 卡通伙伴 · 10”，文案改为“二十五位小伙伴”。
- Rust：`Character` 枚举新增 `Spark/Pocket/Moss/Star/Mochi/Acorn/Coral/Kite/Moon/Honey`，序列化白名单测试同步。
- 行为：整张立绘只有整体轻摆、伸缩、拖起和拖动动作；没有分层纸偶的挥手手臂、眨眼盖片和瞳孔跟随。后续迁移到 Rive 或分层资产时可恢复。

## 2. IP 角色“二创”结果

### 尝试

用 Seedream 5.5 图生图，以 `pikachu-main.png` 为强参考，提示词要求“保留同一角色设计/配色/比例/姿势，只做高质量重绘”，请求返回：

```text
400 The request failed because the output image may be related to copyright restrictions.
OutputImageSensitiveContentDetected.PolicyViolation
```

模型对受版权角色的衍生生成有硬性拦截。没有尝试绕过该拦截；因此本轮**没有用 AI 生成 IP 二创图**。

### 实际采用的优化

对现有九位官方抠像图层（`src/assets/characters/`）做确定性清晰化，不重画、不改造型：

1. alpha < 6 的压缩噪点清零，完全透明像素 RGB 归零（去掉灰边/白雾）。
2. 长边 < 900px 的图层 2×、< 1400px 的图层 1.5× Lanczos 超采样。
3. RGB 做轻度 UnsharpMask（半径 1.2、强度 55%、阈值 2），alpha 保持不变。
4. 纸偶位置、尺寸、动画与 `stockRigs.ts` 完全不变。

龙猫仍是项目内 SVG 重绘，不做改动。

### 备份

- 原始抠像图层：`D:\Coding\References\LittleTomato\2026-12-23-art\ip-originals\current-rigs\`
- 原始 `stockRigs.ts`、`StockCharacter.tsx`、`ReferenceCharacter.tsx`：同目录
- 九位全身合成参考图与源图联系表：同目录 `composites/`、`composites-contact.png`、`sources-contact.png`
- 官方参考原图仍在 `D:\Coding\References\LittleTomato\2026-09-10\`

## 3. 验证

- `npm run check`：通过
- `npm test`：38/38 通过（含 25 位角色的台词覆盖与长度契约）
- `npm run build`：通过，十张 512px 立绘进入 `dist/assets/`
- `cargo test --manifest-path src-tauri/Cargo.toml`：62/62 通过
- `cargo fmt --check`：通过
- `cargo clippy -- -D warnings`：通过
- `npm run tauri build -- --debug --no-bundle`：通过，产物 `D:\Coding\Build\Cargo\debug\little-tomato.exe`
- GUI 实测（隔离运行目录 `D:\Coding\Runtime\LittleTomato-roster-test`，不改日常数据）：
  - 选中 `spark` 启动，桌宠窗口正常渲染新立绘；首次发现 `.tomato` 容器仍带原 CSS 番茄底，已加规则把十位新角色的容器背景与阴影清掉，复测透明正常。证据：`D:\Coding\Temp\lt-spark-window2.png`
  - 选中 `pikachu` 启动，九位官方抠像图层的清晰化没有破坏纸偶布局与动作挂点。证据：`D:\Coding\Temp\lt-pet-window.png`
  - 伙伴小屋网格未单独截图；它与桌宠共用 `PetFeatures`，同一渲染路径已在上面的桌宠窗口验证。

## 4. 边界

- IP 角色图片仍属于各自权利人，不属于 MIT；本轮只是对官方抠像图做了清晰化，**不是原创二创**，也不构成授权证明。原图与优化版都仅限本机个人使用。
- 模型提供商拒绝 IP 衍生生成；若需要真正的“二创”画风，需要换一个不拦截的模型或人工绘制，并自行承担版权风险。
- 新角色目前没有分层骨架，因此没有独立的挥手手臂、眨眼和瞳孔跟随；交互台词与整体动作可用。
- 未提交、未推送。
