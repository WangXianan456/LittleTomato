# 2026-12-23 原创角色 AI 绘图提示词与交付规范

本轮先把正式底稿交给更强的绘画模型。下面的每条主提示词都可**单独完整复制**，不需要再拼接风格前缀。建议每个角色先生成 4 张候选，选定后再做姿势差分；不要一次让模型把五个角色画在同一张图里。

## 通用生成设置

- 画幅：1:1；优先 2048×2048，最低 1024×1024。
- 每个角色单独生成；第一版只画一个标准站姿，不生成多宫格设定表。
- 优先透明 PNG / alpha 通道；不要 JPG。
- 镜头正面、全身、居中，四周至少留 10% 空白；手臂略离开身体，双脚可见，方便后续拆层。
- 五个角色使用同一个模型的同一套风格参数。先确定最满意的角色作为 style reference，再生成其余四位，保持产品线一致。
- 如果工具不支持透明背景，把主提示词最后的透明底要求替换为：

```text
isolated on a perfectly uniform flat neutral gray background (#808080), no background gradient, no texture, no vignette, no floor, no cast shadow, clean high-contrast edges suitable for precise background removal
```

## 通用负面提示词

每次生成都附带：

```text
generic circular body with a pasted-on face, flat icon, emoji, basic clipart, stock vector, crude geometry, preschool doodle, thick black outline, low detail, oversaturated neon colors, cheap mobile-game asset, uncanny valley, creepy expression, photorealistic, live action, human character, realistic food photography, malformed anatomy, extra arms, extra legs, extra eyes, duplicate pupils, crossed eyes, covered eyes, hidden feet, cropped silhouette, motion blur, depth of field, multiple characters, character sheet, collage, border, frame, room, landscape, floor, cast shadow, text, letters, logo, signature, watermark
```

## 1. 小番茄 / tomato

**设计重点**：不是红色圆球，而是有自然分瓣、精细萼片和温暖性格的小番茄玩偶。

```text
Original character concept art for a premium desktop companion, one single full-body chibi character, approximately 2.5-head-tall proportions, sophisticated storybook illustration blended with a soft collectible vinyl-toy sensibility, hand-drawn organic silhouette, restrained painterly detail, soft diffused lighting, subtle volumetric shading, harmonious warm palette, clean readable shapes at small size, polished independent-game character quality. The character is a small plump tomato with a gently asymmetrical natural tomato silhouette, subtle curved segment grooves, coral-red and warm vermilion skin with a delicate peach-colored highlight, a sculpted five-lobed green calyx with individually shaped pointed leaves, fine leaf veins, and a short curved stem. Give the character large warm dark-brown eyes with clean white eye whites and two restrained catchlights, softly curved eyebrows, rosy cheeks with two tiny freckles on each side, and a small joyful open smile with a visible tongue. Short rounded mitten-like arms slightly away from the torso and small separated feet. Friendly, emotionally reassuring, quietly confident, never hyperactive. Front view, straight-on camera, both eyes fully open and visible, full silhouette centered with at least 10 percent empty margin, arms and feet easy to separate for animation, isolated on a transparent background with an alpha channel, no floor and no cast shadow, one character only, no text or props.
```

建议文件名：`tomato-base.png`

## 2. 蜜桃桃 / peach

**设计重点**：蜜桃轮廓、果缝、两片叶与小象牙花饰；温柔但不过度幼态。

```text
Original character concept art for a premium desktop companion, one single full-body chibi character, approximately 2.5-head-tall proportions, sophisticated storybook illustration blended with a soft collectible vinyl-toy sensibility, hand-drawn organic silhouette, restrained painterly detail, soft diffused lighting, subtle volumetric shading, harmonious pastel palette, clean readable shapes at small size, polished independent-game character quality. The character is a soft peach companion with a recognizable peach silhouette and a shallow top cleft, a subtle curved fruit seam flowing down the body, a velvety apricot-to-rose-pink skin gradient, creamy warm highlights, two individually shaped green leaves with delicate veins, a short natural stem, and one small ivory five-petal blossom tucked beside the leaves. Give the character large gentle mauve-brown eyes with clean white eye whites and restrained catchlights, tiny outer eyelashes, relaxed eyebrows, soft rose blush, and a small shy closed-mouth smile. Short rounded arms slightly away from the torso and small separated feet. Calm, tender, slightly shy but emotionally secure, elegant rather than overly childish. Front view, straight-on camera, both eyes fully open and visible, full silhouette centered with at least 10 percent empty margin, arms and feet easy to separate for animation, isolated on a transparent background with an alpha channel, no floor and no cast shadow, one character only, no text or props.
```

建议文件名：`peach-base.png`

## 3. 芽芽 / sprout

**设计重点**：饱满种子身体、清晰叶脉、浅奶油种皮与小小叶形刺绣。

```text
Original character concept art for a premium desktop companion, one single full-body chibi character, approximately 2.5-head-tall proportions, sophisticated storybook illustration blended with a soft collectible vinyl-toy sensibility, hand-drawn organic silhouette, restrained painterly detail, soft diffused lighting, subtle volumetric shading, harmonious botanical palette, clean readable shapes at small size, polished independent-game character quality. The character is a small plump seedling companion with a softly tapered seed-shaped body rather than a circle, pale pistachio and sage-green coloring, a lighter cream seed-coat panel on the lower belly with a tiny embroidered leaf emblem, and a curved green sprout stem growing from the top. Two large individually shaped young leaves spread in different directions, with delicate branching veins and slightly imperfect hand-drawn edges. Give the character large curious deep-green eyes with clean white eye whites and restrained catchlights, lifted friendly eyebrows, muted peach blush, a tiny hopeful smile, short rounded arms slightly away from the torso, and small separated feet. Curious, quietly optimistic, like a companion who grows alongside the user. Front view, straight-on camera, both eyes fully open and visible, full silhouette centered with at least 10 percent empty margin, arms and feet easy to separate for animation, isolated on a transparent background with an alpha channel, no floor and no cast shadow, one character only, no flowerpot, no soil, no text.
```

建议文件名：`sprout-base.png`

## 4. 云朵 / cloud

**设计重点**：真正由云团构成的剪影，白蓝层次与金色星月刺绣；不要天空背景。

```text
Original character concept art for a premium desktop companion, one single full-body chibi character, approximately 2.5-head-tall proportions, sophisticated storybook illustration blended with a soft collectible vinyl-toy sensibility, hand-drawn organic silhouette, restrained painterly detail, soft diffused lighting, subtle volumetric shading, harmonious pale-blue palette, clean readable shapes at small size, polished independent-game character quality. The character is a small cloud companion whose entire silhouette is formed by five softly sculpted overlapping cloud puffs of varied sizes, with a larger central body and smaller uneven crown puffs, pearl-white upper surfaces and cool powder-blue lower shading. Add a tiny golden crescent moon and two small stars embroidered on the lower belly, with delicate visible stitching. Give the character large relaxed slate-blue eyes with clean white eye whites and restrained catchlights, soft eyebrows, muted rose blush, a barely visible peaceful smile, small cloud-like arms slightly away from the torso, and two tiny separated feet. Airy, calm, emotionally safe, never sleepy by default. Front view, straight-on camera, both eyes fully open and visible, full silhouette centered with at least 10 percent empty margin, arms and feet easy to separate for animation, isolated on a transparent background with an alpha channel, no floor and no cast shadow, one character only, no sky scene, no rainbow, no rain, no text.
```

建议文件名：`cloud-base.png`

## 5. 奶油猫 / cat

**设计重点**：奶油色大头小猫、焦糖斑纹、耳尾结构、灰绿项圈与小铜铃。

```text
Original character concept art for a premium desktop companion, one single full-body chibi cat character, approximately 2.5-head-tall proportions, sophisticated storybook illustration blended with a soft collectible vinyl-toy sensibility, hand-drawn organic silhouette, restrained painterly detail, soft diffused lighting, subtle volumetric shading, harmonious cream-and-caramel palette, clean readable shapes at small size, polished independent-game character quality. The character is a small cream-colored cat with a large gently rounded head, a compact body, pointed ears with dusty-rose inner ear shapes, a caramel patch over one ear and one side of the forehead, three subtle caramel forehead stripes, a softly curled tail clearly separated from the body, tiny visible paws, and a muted teal collar with one small brass bell. Give the character large calm warm-brown eyes with clean white eye whites and restrained catchlights, a tiny dusty-rose triangular nose, a small contented two-curve cat mouth, delicate whiskers, and subtle peach blush. Quiet, observant, affectionate without being clingy. Front view, straight-on camera, both eyes fully open and visible, ears, tail, arms and all feet fully visible, full silhouette centered with at least 10 percent empty margin, limbs easy to separate for animation, isolated on a transparent background with an alpha channel, no floor and no cast shadow, one character only, no accessories beyond the collar and bell, no text.
```

建议文件名：`cat-base.png`

## 选定底稿后的姿势差分提示词

先保存五位各自的 `base.png`。后续把对应底稿作为**强角色参考图 / image reference**，再逐张生成差分，不要重新文生图换一套形象。

通用模板：

```text
Using the supplied approved character image as a strict identity reference, preserve exactly the same original character design, silhouette, proportions, palette, facial features, materials, line quality and rendering style. Generate one single full-body image of this same character in the following pose: [POSE]. Keep the same front camera, scale, centered composition and transparent background. Keep the full silhouette visible with at least 10 percent margin. Do not redesign the character, do not add clothing or props, do not change eye spacing or head size, no text, no watermark, no floor and no cast shadow.
```

| 文件 | 替换 `[POSE]` 的内容 |
|---|---|
| `pet.png` | `delighted closed happy eyes shaped like gentle upward arcs, a warm smile, relaxed arms, subtle contented cheek blush` |
| `wave.png` | `the arm on the viewer's right raised in a friendly wave, the other arm relaxed, open eyes and a bright expression` |
| `stretch.png` | `both short arms lifted comfortably upward, a relaxed stretching expression, feet still visible and separated` |
| `sleeping.png` | `peaceful fully closed curved eyelids, relaxed mouth, slightly lowered arms, calm resting face; no Z letters and no text` |
| `lifted.png` | `the body gently lifted with both arms slightly raised and feet dangling, surprised but still pleasant open eyes` |

## 交付与筛选标准

1. **优先选剪影，不要只看脸部细节**：把候选缩到 160px 高，仍应一眼分辨五个角色。
2. 五张图的头身比、眼睛风格、描边粗细、光源方向要一致；不能接受每个角色像来自不同游戏。
3. 透明边缘不能有白边、灰雾、背景反光或烘焙地面阴影。
4. 基础图必须双眼睁开，眼珠、眼皮和手臂不能被遮挡，否则后续动画拆分成本高。
5. 保存模型名称、提示词、seed、风格参考图及原图；不要只保留压缩后的聊天截图。
6. 若模型支持分层输出，优先拆分：身体、左臂、右臂、左脚、右脚、眼睛、嘴巴、头顶配饰、尾巴（猫）。不支持时先交付高清透明 PNG，再做人工/程序拆层。

推荐目录：

```text
art-source/
  tomato/{base,pet,wave,stretch,sleeping,lifted}.png
  peach/{base,pet,wave,stretch,sleeping,lifted}.png
  sprout/{base,pet,wave,stretch,sleeping,lifted}.png
  cloud/{base,pet,wave,stretch,sleeping,lifted}.png
  cat/{base,pet,wave,stretch,sleeping,lifted}.png
```

## 项目记录与边界

- 用户反馈当前原创角色仍是“圆形换色＋同一表情”，明确要求更高美术完成度。
- 最初候选包括手写 SVG、只重绘默认角色、只美化卡片和完整 Rive 管线；用户随后明确选择先用更强绘画模型生成正式底稿。
- 本轮只交付提示词与资产规范，**尚未替换应用内形象，也没有宣称已经得到专业画师级成图**。
- 未接入的临时 `OriginalCharacter.tsx` 已撤回；运行代码保持上一版，未新增依赖、未调用在线模型。
- 下一轮应在用户带回候选图后：选定五套底稿 → 透明底/拆层 → 动画接入 → 主窗和伙伴小屋实机验收。
