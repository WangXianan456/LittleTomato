# 2026-12-27 夜间迭代 W-B：视觉打磨、工程闸门与占用测量

## 视觉目标

这波不追求"更多素材"，而是把已有的 25 位伙伴和成长状态**看得见**。三个目标：

1. **陪伴看得见**：每位伙伴有自己的强调色、接地阴影与专注光晕，瞌睡和悬停姿态更自然；
2. **成长看得见**：不打开设置，只从脚边装饰的形状、数量、大小就能看出阶段与阶段内进度；里程碑有一次不打扰的庆祝；
3. **设置页像一个"伙伴小屋"**：分色相的卡片底、胶囊导航、稳定的间距节奏、深色主题与焦点对比度。

硬约束：只改 CSS 与内联 SVG，不新增第三方依赖，素材体积纳入工程闸门。

相关提交：`f476cfe`（本波主体）；承接 [W-A 记录](2026-12-27-night-wave-a.md) 的接线。

## 25 位伙伴的调色板与光效

### `src/characterPalette.ts`

- 纯查表 + 安全回退：25 位伙伴各有 `accent` / `glow` / `shadow`；未知 id 回退"小番茄"的暖色，保证每个自定义属性都有值。
- 不读时钟、DOM、存储或网络，测试与非浏览器环境都能直接 import。
- `paletteVars(id)` 返回 `--character-accent` / `--character-glow` / `--character-shadow`，`src/App.tsx` 把这三个自定义属性铺在 `.pet-stage` 上。
- 取值是低饱和暖色，落在既有的奶油/陶土色系里：`glow` 是半透明光晕，`shadow` 是带角色色的接地阴影，都比强调色更暗更柔。

### `src/characterAura.css`

- **接地阴影**：`.pet-stage > .character-ground-shadow` 用 `radial-gradient` + `blur(6px)`；被拎起时（`data-lifted="true"`）不透明度降到 0.4 并横向摊开，强化离地感；深色主题先垫一层中性暗影再叠角色色，避免在深底发灰。
- **聚焦光晕**：`.pet-stage::before` 的径向光默认 `opacity: 0`，桌宠处于专注心情时（`.tomato[data-mood="focus"]`，用 `:has()` 传给舞台）淡入；内核支持 `color-mix()` 时直接取角色强调色，否则用 `--character-glow` 兜底。
- **悬停微抬**：`.pet-stage:hover .pet-depth` 上抬 2px 并轻微提亮，按下回到原位。抬升写在 `.pet-depth` 的 `translate` 上，不占用拖拽物理正在写的 `--lift` / `translate`。
- **瞌睡姿态**：整张立绘（`.art-image`）在 `data-sleeping="true"` 时轻微侧倾、缩小、下沉；分层纸偶的闭眼规则仍留在 `App.css`，不覆盖。
- **减少动画**：`.reduce-motion` 下关闭全部过渡与位移，只保留静态倾斜（姿态不是动画）。

## 成长装饰（脚边）

- `src/growthAccentModel.ts`：把成长快照折叠成装饰参数。形状与阶段一一对应：`sprout` → 嫩芽、`leaf` → 叶片、`flower` → 小花、`fruit` → 小果；数量 1–3 随阶段递增；整体缩放 0.6（`sprout`）→ 0.75 → 0.88 → 1（`fruit`）；阶段内进度决定"张开程度"。
- `src/GrowthAccents.tsx`：内联 SVG 画装饰，`aria-hidden`，不含任何用户可见文案（阶段名仍在登记表）；`count` / `scale` / `progress` 在组件内再夹一次，损坏数据不会画出多余节点或超大图形；`reducedMotion` 关闭摇摆动画但保留静态几何；每个形状带一层接地椭圆，让它"长在脚边"而不是浮在空中。
- `src/App.tsx`：装饰层挂在 `.pet-stage` 内，用 `growthAccent(growth)` 取参，不依赖任何面板是否打开。

## 一次性庆祝

- `src/celebrationMoments.ts`：`celebrationForStageUp` 只在阶段严格升高时返回；`celebrationForFirstFocus` 只在"上次 0 次完成、这次 ≥ 1 次"时返回。阶段一律由 `stageForGrowth` 推导，`previous.stage` 被篡改也不会触发假升级；损坏数据返回 null 而不抛异常。一次完成同时满足两种条件时，调用方按优先级只展示一个（阶段升级优先）。
- `src/Celebration.tsx` + `src/celebration.css`：`role="status"` + `aria-live="polite"`，不是对话框、不抢焦点、不铺整窗遮罩；`CELEBRATION_AUTO_DISMISS_MS = 5000`，同一个 `kind + stage` 重新渲染不会重置计时；信息栏收起（紧凑态）时隐藏；减少动画时去掉彩纸与位移动画，只留淡入。
- `src/App.tsx`：完成事件里按 `celebrationForStageUp(previous, next) ?? celebrationForFirstFocus(previous, next)` 取一个，`setExpanded(true)` 打开信息栏，保证一次完成最多一个浮层。

## 设置页打磨

`src/SettingsPanel.css` 本轮 +50 / −19 行：

- **变量表扩充并补齐深色覆盖**：焦点环 `--focus`、导航 `--nav-text` / `--nav-hover` / `--nav-current` / `--nav-current-bg`、四组卡片色相底 `--tint-warm` / `--tint-green` / `--tint-sky` / `--tint-amber`、`--card-ground` / `--sel-line` / `--sel-glow` / `--card-lift`。
- **伙伴小屋卡片**：按角色色相取一组柔和渐变底（用 `:has()` 按 `data-palette` 分组）；悬停抬升 2px 加阴影；选中态是 2px 描边 + 内发光 + 底部投影；立绘底加一层椭圆地面投影。
- **导航**：选中项变成胶囊底（`border-radius: 999px`）加左侧 3px 强调条；`padding` 与 `gap` 重排；窄窗（≤ 560px）改为横向排列时隐藏强调条。
- **间距节奏**：分区标题 18px / 行高 1.35 / 字距 .2px，标题到正文 8px，分区下边距 16px，卡片间距 12px；小标签 10px / 字距 2.4px。
- **焦点环**：`:is(button,input,select):focus-visible` 改用 `var(--focus)`，两套主题各取一个高对比色（注释里写明目标 ≥ 4.5:1，未实测）。
- **网格与动效**：伙伴小屋 ≥ 820px 三列、≥ 1180px 四列，`minmax(0,1fr)` 保证 25 张卡不溢出；`prefers-reduced-motion: reduce` 时关闭卡片与导航的过渡和位移。
- 成长页外层由 `:has(> .growth-panel)` 命中，与其它页共用同一套分区间距，内部规则仍归 `growthPanel.css`。

## 工程闸门

`scripts/check-gates.mjs` + `npm run check:gates`：五组静态、无网、可重复的检查。

1. **本地优先**：`src/**/*.ts(x)` 与 `src-tauri/src/**/*.rs` 不得出现 `localStorage`、`sessionStorage`、`IndexedDB`、`XMLHttpRequest`、`WebSocket`、`eval(`、`fetch(`、`http://`、`https://`。
2. **素材预算**：`src/assets` 合计 ≤ 8 MB、单文件 ≤ 1.5 MB；`art-source` 合计 ≤ 30 MB、单文件 ≤ 3 MB。
3. **依赖白名单**：运行时依赖只能是 `@tauri-apps/api`、`react`、`react-dom`，开发依赖固定六项。
4. **文案登记**：`validateContent()` 无问题，且登记总数不低于基线 422 条。
5. **角色覆盖**：25 位伙伴都有 `accent` / `glow` / `shadow` 与对应的 CSS 变量。

写作时实跑输出：

```text
· src/assets: 55 个文件，合计 6.36 MB
· art-source: 17 个画稿文件，合计 25.36 MB（不入安装包）
· 文案：422 条登记，0 个问题
· 角色：25 位伙伴全部具备调色板变量

工程闸门通过。
```

`art-source` 的 17 个文件是 15 张画稿 PNG + 2 个说明文档；它只作画稿源，不进入安装包。

## 占用测量方案

`scripts/measure-idle.ps1` + `npm run measure:idle`：

- `npm run measure:idle` 先 `tauri build --debug --no-bundle`，再调用脚本；
- 脚本在独立运行目录启动 debug 应用，预热 12 秒，然后两段各 30 秒采样：
  - `visible-idle`：桌宠可见、待机呼吸动画在跑；
  - `idle-settled`：等到 `IDLE_SETTLE_MS`（60 秒）之后，渲染计划已经停掉循环动画；
- 每段记录 `cpuSeconds`、`cpuPercentOfOneCore`（单核百分比）、`workingSetMB`、`peakWorkingSetMB`，另记一次启动耗时；
- 证据 JSON 写入独立的证据目录（D 盘运行时目录下），文件名带时间戳；
- 脚本注释与输出按纯 ASCII 写，避免 Windows PowerShell 把无 BOM 的 UTF-8 脚本按 ANSI 读（写作时这次修订尚未提交）。

**状态：脚本已提交（写作时脚本还有一次未提交的修订，字段名与默认参数以仓库当前内容为准），但还没有在最终产物上跑过；证据目录为空，本轮没有任何 idle CPU / 内存实测数字可引用，正文也不写估算值。**

## 素材生成受阻

- 外部图像生成通道不可用：夜间执行时 `seedream_image` 返回鉴权失败（HTTP 401，密钥被停用）。
- 因此本轮**没有**新增任何动作或表情差分，也没有重绘角色；W-B 的全部视觉改动都是 CSS 与内联 SVG，作用在既有素材（`src/assets`）之上。
- 没有尝试绕过该接口，也没有改用其它联网通道（本地优先约束仍然有效）。

## 自动化验证（写作时实跑）

| 检查 | 结果 |
|---|---|
| `npm run check` | 通过（`tsc --noEmit`） |
| `npm test` | 提交 `f476cfe` 时点 **332 / 332** 通过；写作时工作区（含并行开发中的 Wave C 改动）为 **341 / 341** |
| `npm run check:lines` | 422 条，0 问题 |
| `npm run check:gates` | 通过（见上） |
| `npm run build` | 通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | **67 项通过** |

## 未验收项

- **真实窗口截图**：Computer Use 的应用访问授权请求超时（用户不在电脑前），没有拿到真实窗口截图；调色板、光晕、成长装饰、庆祝浮层与设置页打磨只有浏览器无头探针（Chromium headless + 模拟 Tauri internals，产物在被忽略的 `.tmp` 目录）。
- **无头探针的局限**：探针跑在普通浏览器里，`invoke` 是 mock，没有 WebView2 的真实合成、窗口边框、DPI 与缩放，不能当作目视验收。
- **对比度**：设置页焦点环与深色主题的对比度按注释里的设计目标取色，没有做实测计算或目测。
- **多列断点**：820px / 1180px 的三列、四列只在无头探针里试过，没有在真实设置窗口宽度下目测。
- **减少动画**：`prefers-reduced-motion` 的系统级开关在真实 Windows 上未实测（只有注入 `matchMedia` 的单测）。
- **idle 占用**：见上，脚本未跑，无数字。

## 下一步

1. 补真实窗口截图：伙伴小屋（浅色/深色）、成长页、庆祝浮层、脚边装饰特写。
2. 通道恢复后补动作与表情差分：优先"挥手 / 伸懒腰"两套，统一透明底与画布尺寸，产出后纳入 `characterPack` 校验与素材预算。
3. 在最终产物上跑 `npm run measure:idle`，把证据 JSON 与数字补进本文档和 [W-A 记录](2026-12-27-night-wave-a.md)。
4. 做一次对比度实测（焦点环、深色主题的正文与次要文字）。
