# 原创角色底稿（Seedream 5.5）

生成日期：2026-12-23  
模型：火山方舟 Doubao-Seedream-5.5（`doubao-seedream-5-5-261028`）  
接口：`POST https://ark.cn-beijing.volces.com/api/v3/images/generations`  
参数：`size=2048x2048`、`background=transparent`、`output_format=png`、`watermark=false`、`response_format=url`  
提示词：来源为 [原创角色 AI 绘图提示词与交付规范](../../docs/2026-12-23-original-art.md)，每条主提示词后追加该文档的通用负面提示词（以 `Strictly avoid:` 开头）。  
生成方式：五个角色统一使用同一模型与同一套提示词结构；本轮未使用风格参考图，避免角色特征串味。

## 最终底稿

| 角色 | 文件 | 尺寸 | 字节 | SHA-256（前 16 位） |
|---|---|---|---|---|
| tomato | [base.png](tomato/base.png) | 2048×2048 | 1,900,528 | `c29101b0721fa372` |
| peach | [base.png](peach/base.png) | 2048×2048 | 1,976,521 | `552300a2df4054de` |
| sprout | [base.png](sprout/base.png) | 2048×2048 | 1,410,967 | `086c1a93d01dac2b` |
| cloud | [base.png](cloud/base.png) | 2048×2048 | 2,112,765 | `843505c08ea16c31` |
| cat | [base.png](cat/base.png) | 2048×2048 | 1,562,995 | `8c5d992becb2dadd` |

全部为带 alpha 通道的 RGBA PNG。

## 目录说明

```text
art-source/
  <role>/
    base.png             已裁正、居中、保留至少 10% 空白边缘的交付底稿
```

- 模型原始输出与额外候选存放在 D 盘参考库：`D:\Coding\References\LittleTomato\2026-12-23-art\companions\<role>\{raw,candidates}\`，不进入仓库。
- 额外候选：
  - `tomato/candidates/candidate-2.png`：另一个番茄方向，构图更满。
  - `cat/candidates/candidate-1.png`：毛绒质感、站姿。
  - `cat/candidates/candidate-2.png`：光滑质感、坐姿（未采用，因不符合标准站姿要求）。
- 采用 cat 的第 3 个方向（站姿 + 光滑手绘质感），与其余四位的渲染语言更一致。

## 后处理

1. 将 alpha < 8 的压缩噪点清零，并清空完全透明像素的 RGB，避免灰雾/白边。
2. 以有效 alpha 的包围盒裁切，四周保留约 2.5% 过渡区。
3. 内容最长边缩放至 1620 px（画布 2048 px 的 79.1%），居中粘贴到 2048×2048 透明画布。
4. 保证四边空白 ≥ 10%（实测最小边距 253 px，约 12.4%）。

## 预览

- 160 px 剪影对比（浅灰底）：[base-lineup.png](../../docs/assets/original-art/base-lineup.png)
- 深色底边缘检查：[base-lineup-dark.png](../../docs/assets/original-art/base-lineup-dark.png)

## 已知边界

- Ark 图片接口的响应没有返回 seed，本轮无法记录 seed；提示词、原始输出和生成日期已保留。
- 每个角色本轮先交付 1 张主底稿，未做“每角色 4 张候选”的完整矩阵；tomato 与 cat 另有多张备选。
- 姿势差分（`pet/wave/stretch/sleeping/lifted`）尚未生成，应先用选定底稿作为强身份参考图再做 image-to-image。
- 这些底稿尚未接入应用，也未转成矢量分层或 Rive 资产。
