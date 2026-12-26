# 十位原创卡通伙伴底稿

生成日期：2026-12-23  
模型：火山方舟 Doubao-Seedream-5.5（`doubao-seedream-5-5-261028`）  
参数：`size=2048x2048`、`background=transparent`、`output_format=png`、`watermark=false`  
方法：四段式提示词——固定风格锁 + 50+ 词身份锚点 + 姿态画幅 + 通用负面词；提示词与设定见 [十位原创卡通伙伴替换方案](../../docs/2026-12-23-original-roster.md)。

## 与原有 IP 角色的对应

这些是**原创替换设计**，不是对原角色的重绘。

| 新 ID | 名字 | 替换定位 | 避免的 IP 特征 |
|---|---|---|---|
| `spark` | 小闪 | 电系元气搭档 | 不画黄色电鼠、尾巴闪电 |
| `pocket` | 兜兜 | 口袋帮手 | 不画蓝色机器猫、四次元口袋 |
| `moss` | 木木 | 森林大朋友 | 不画灰色圆胖森林兽、尖耳 |
| `star` | 星糖 | 粉色星星元气 | 不画粉色圆球 |
| `mochi` | 奶糖 | 蝴蝶结温柔日常 | 不画白猫、蝴蝶结猫 |
| `acorn` | 橡果 | 捣蛋小孩 | 不画真人五岁男孩 |
| `coral` | 珊瑚 | 海洋乐天派 | 不画黄色海绵 |
| `kite` | 小筝 | 大耳飞行伙伴 | 不画白色大耳小狗 |
| `moon` | 月牙 | 酷系小恶魔 | 不画粉黑兔子恶魔 |
| `honey` | 蜜蜜 | 蜂蜜温柔伙伴 | 不画黄色小熊、红上衣 |

## 文件

```text
cartoon-originals/<id>/
  base.png        2048×2048 交付底稿（透明，居中，四边留白 ≥10%）
```

采用的模型原始输出与未采用备选保存在 `D:\Coding\References\LittleTomato\2026-12-23-art\cartoon-originals\<id>\{raw,candidates}\`，不进入仓库。

后处理：alpha<8 的噪点清零并清空全透明像素 RGB；按有效轮廓裁切、保留约 2.5% 过渡区；内容最长边缩至 1620px 后居中贴回 2048 透明画布。

## 预览

- [浅色 160px 剪影](<../../docs/assets/original-art/roster-originals-lineup.png>)
- [深色 5×2 总览](<../../docs/assets/original-art/roster-originals-dark.png>)
- [奶油底 5×2 板](<../../docs/assets/original-art/roster-originals-board.png>)

## 边界

- 这十位已接入伙伴小屋，运行代码用 512px 整张立绘渲染；详见 [伙伴接入记录](../../docs/2026-12-23-roster-integration.md)。
- 完整底稿是单张全身图；目前只有整体轻摆/伸缩/拖起动作，尚未补分层骨架或 Rive 状态机。
- Ark 图片接口没有返回 seed，记录保留提示词、原始输出与哈希。
