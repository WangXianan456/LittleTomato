# 十位原创卡通伙伴替换方案（2026-12-23）

## 背景

现有十位卡通伙伴（皮卡丘、哆啦 A 梦、龙猫、卡比、Hello Kitty、小新、海绵宝宝、玉桂狗、库洛米、维尼熊）使用官方图片抠像或同人重绘，权利归各自权利人，不属于 MIT 许可，也不适合随公开仓库分发。用户已确认走**原创替换**：保留每位伙伴的玩法定位与性格，重新设计我们自己的角色，用刚确定的 Seedream 5.5 画风统一出图。

## 提示词方法（本轮自我优化）

参考并吸收了以下公开经验：

- [Character Design Sheet](https://skillhub.360.com/skills/101-skills/superpowers/character-design-sheet)：“描述锚点”要点——每个角色写一段 50+ 词、跨图复用的身份描述；明确 2–3 头身；先写瞳色；用具体色号而不是“红色/蓝色”这类泛称；保持提示词结构不变，只替换角色段落。
- [Seedream 5.5 官方教程](https://docs.volcengine.com/docs/ark/seedream-5-5)：“提示词优化模式”标准模式、原生 RGBA、多轮编辑一致性；文生图直出透明通道。
- [character sheet 提示词实践](https://github.com/ai-boost/awesome-image-video-prompts/blob/093bb86151b692b9801a3261c01342bd22c38080/pages/zh/image-character.md)：身份锚点、固定要点、干净背景、柔和均匀光线。
- [图像提示词六段式](https://huggingface.co/spaces/Persson12/Cadio-ai-cad/blob/main/.claude/skills/seo-image-gen/references/prompt-engineering.md)：用自然语言叙事段落，不堆逗号标签。

落地的提示词结构固定为四段：

1. **风格锁（逐字复用）**：storybook + collectible vinyl-toy，2.5 头身，哑光漆面、细暖棕描边、双阶柔和赛璐璐阴影、左上柔光、右上加暖轮廓光，无高光反射，160px 可读。
2. **身份锚点（每角色 50+ 词）**：物种/体型、3–4 个具体色号、标志性剪影特征、眼睛色号与高光、眉毛、腮红、嘴型、手臂与脚。
3. **姿态与画幅**：正面、全身、中性站姿、手臂离身、双脚可见且分离、居中、≥10% 留白、透明底、无地面/投影、单角色。
4. **负面提示词**：排除圆球换脸、表情包、低质矢量、写实、多角色、设定表、文字、水印等。

一致性策略：十位共用同一风格锁与负面词；每个角色只替换身份锚点。不使用图生图，避免把其他角色的特征带进来；后续姿势差分才使用选定底稿做强参考。

## 角色设定

| ID | 中文名 | 替换的 IP 定位 | 核心剪影 | 主色 / 瞳色 | 标志物 | 性格 |
|---|---|---|---|---|---|---|
| `spark` | 小闪 | 电系元气搭档 | 小鹿角 + 长耳 | 琥珀 `#E8963C` / 榛棕 `#7A4A2B` | 闪电形小鹿角 | 元气、鼓励 |
| `pocket` | 兜兜 | 口袋帮手 | 宽面罩 + 大肚兜 | 青灰 `#5E8C86` / 深棕 `#5A3A28` | 奶油色斜挎肚兜与铜扣 | 可靠、爱帮忙 |
| `moss` | 木木 | 森林大朋友 | 矮圆树桩 + 叶耳 | 树皮 `#7A5A3C`、苔绿 `#6E8B4A` / 深棕 `#3E2E22` | 苔藓叶冠、蘑菇腹纹 | 安静、包容 |
| `star` | 星糖 | 粉色星星元气 | 绵羊毛卷 + 星形顶毛 | 薰衣草粉 `#D8C3E8` / 紫 `#6B4E8E` | 金色星形胸针 | 开朗、治愈 |
| `mochi` | 奶糖 | 蝴蝶结白猫 | 长垂耳 + 圆尾 | 奶白 `#FFF7EC` / 可可 `#6B4A34` | 薄荷绿小蝴蝶结 | 温柔、害羞 |
| `acorn` | 橡果 | 捣蛋五岁小孩 | 橡果帽 + 小身体 | 果帽棕 `#8A5A34`、米色 `#F2DFC0` / 深棕 `#3A2A22` | 帽顶小绿叶 | 鬼点子、俏皮 |
| `coral` | 珊瑚 | 海洋乐天派 | 半透明水母伞 | 珊瑚粉 `#F28C93` / 海蓝 `#3F7C8C` | 伞缘小贝壳夹 | 乐观、爱玩 |
| `kite` | 小筝 | 大耳飞行小狗 | 巨耳 + 滑翔膜 | 薄荷灰 `#9CBCAE` / 青绿 `#3E7A72` | 像小披风的滑翔膜 | 好奇、轻盈 |
| `moon` | 月牙 | 酷系小恶魔 | 折翼 + 月牙冠 | 墨紫 `#4A3A55`、淡紫 `#C7B6DD` / 丁香紫 `#8E7AB5` | 金色月牙额饰、小虎牙 | 外冷内软 |
| `honey` | 蜜蜜 | 蜂蜜温柔熊 | 条纹绒毛 + 小翅 | 琥珀 `#E8A83C`、奶白 `#FFF3D9` / 暖棕 `#6B4A2E` | 胸前蜂蜜滴挂饰 | 黏人、满足 |

这些设计刻意避开原 IP 的物种 + 标志色 + 招牌特征组合：不画黄电鼠、蓝机器猫、灰胖森林兽、粉圆球、白猫蝴蝶结、真人小男孩、黄海绵、白大耳狗、黑白粉小恶魔、黄熊红衫。

> `pocket` 实际出图呈现为青灰色小浣熊（宽面罩、环纹尾、大肚兜），保留“口袋帮手”的定位与名字“兜兜”。

## 文件规划

```text
art-source/cartoon-originals/<id>/
  base.png        交付底稿（2048×2048，透明，≥10% 留白）
  raw/base.png    模型原始输出
```

十张底稿与一张总览图完成后，再进入应用接入：新 ID、角色文案、Rust 枚举/设置白名单、纸偶分层或 Rive 资产、测试与 Windows 实机验收。**本轮先交美术，不改运行代码。**

## 状态

- [x] 确定十位原创设定与提示词结构
- [x] 生成十张底稿并逐张目检
- [x] 总览图、深色边缘检查
- [x] 应用接入：十位已加入伙伴小屋，使用 512px 整张立绘渲染（见 [伙伴接入记录](2026-12-23-roster-integration.md)）

## 产出（2026-12-23）

参数：Doubao-Seedream-5.5（`doubao-seedream-5-5-261028`），2048×2048，`transparent`，`png`，无水印。提示词为四段式（风格锁 + 身份锚点 + 姿态画幅 + 负面）。

| ID | 文件 | 字节 | SHA-256（前 16 位） |
|---|---|---|---|
| spark | [base.png](../art-source/cartoon-originals/spark/base.png) | 1,600,466 | `b92f061b18c44251` |
| pocket | [base.png](../art-source/cartoon-originals/pocket/base.png) | 1,951,564 | `a8b2dd2e2b4b5fd1` |
| moss | [base.png](../art-source/cartoon-originals/moss/base.png) | 2,281,776 | `d417a9cb3d9347a6` |
| star | [base.png](../art-source/cartoon-originals/star/base.png) | 1,767,752 | `31cceb06641daaf8` |
| mochi | [base.png](../art-source/cartoon-originals/mochi/base.png) | 1,276,744 | `1b99335bd2f9597d` |
| acorn | [base.png](../art-source/cartoon-originals/acorn/base.png) | 1,524,678 | `23b181bb28f7c579` |
| coral | [base.png](../art-source/cartoon-originals/coral/base.png) | 1,769,781 | `1a56bcf1fdbf7d14` |
| kite | [base.png](../art-source/cartoon-originals/kite/base.png) | 1,838,803 | `3c3e2bc85f9fd95e` |
| moon | [base.png](../art-source/cartoon-originals/moon/base.png) | 2,048,222 | `845c1c5ab8c31ab6` |
| honey | [base.png](../art-source/cartoon-originals/honey/base.png) | 1,559,359 | `0bc07805069906ea` |

- 候选与原始输出：`D:\Coding\References\LittleTomato\2026-12-23-art\cartoon-originals\<id>\{raw,candidates}\`（不进入仓库）；spark 试了 3 个方向，moss/honey/kite 各重生成 1 次以收敛到统一画风。
- 预览：[浅色 160px 剪影](assets/original-art/roster-originals-lineup.png)、[深色 5×2 总览](assets/original-art/roster-originals-dark.png)、[奶油底 5×2 板](assets/original-art/roster-originals-board.png)。
- 验证：十张均为 2048×2048 RGBA，四角 alpha=0；后处理后四边留白最小 255px（约 12.5%），满足 ≥10%；160px 剪影可区分。
- 未运行应用测试：本轮不改 `src/`、`src-tauri/` 或构建配置。
