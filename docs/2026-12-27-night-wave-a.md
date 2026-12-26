# 2026-12-27 夜间迭代 W-A：把成长与陪伴接成闭环

## 背景

12-25 的 `gaint/wave1` 已经落地八项纯逻辑内核：三态陪伴（`src/companion.ts`）、休息仪式（`src/restRitual.ts`）、首次引导状态机（`src/onboarding.ts`）、成长内核（`src/growth.ts`）、环境反应规则（`src/ambient.ts`）、渲染调度（`src/renderScheduler.ts`）、系统主题解析（`src/appearance.ts`）与角色包格式/校验器（`src/characterPack.ts`）。它们有单测、有明确的输入输出，但用户看不到：没有持久化，没有面板，也没有接线。

本夜第一波（W-A）就是接线：给前端一份可持久化的状态读写能力，把成长、首次引导、休息仪式、三态陪伴与环境反应接进真实窗口，让"真正完成一轮"这件事真的改变桌宠的状态。

相关提交：`19e179d`（起点合并）、`aa263fa`、`ca81fcb`、`c5a3467`、`07f6b2c`、`1802efa`、`8288978`。

## 范围

- **Rust 侧**：新增前端状态读写命令 `state_get` / `state_set`，带键白名单与 JSON、体积校验。
- **前端持久化**：`src/stateStore.ts`（信封读写）、`src/growthStore.ts`（快照规范化与完成记录映射）。
- **用户可见面板**：设置页「成长」、首启三步引导、互动面板里的「小休息仪式」、一次性庆祝浮层。
- **适配层**：三态陪伴（`companionWiring`）、环境反应（`ambientWiring`）、渲染计划（`renderPlan` + `reducedMotion`）。
- **集成**：`src/App.tsx` 接完成事件、庆祝、引导询问、备份恢复重读；`src/SettingsPanel.tsx` 增加「成长」标签页。

范围之外：动作/表情差分素材（见 [W-B 记录](2026-12-27-night-wave-b.md)）、成就系统、跨设备同步、任何联网上报。

## 实现要点（按模块）

### Rust：`state_get` / `state_set`

- 新增 `src-tauri/src/state_store.rs`，`src-tauri/src/commands.rs` 暴露两条命令，`src-tauri/src/lib.rs` 注册。
- 键规则：只接受 `growth.` / `onboarding.` / `ui.` 三个前缀，键长 1–64 字节，前缀之后只允许 ASCII 字母数字与 `._-`。白名单的作用是让 `state_set` 不能变成改写 `app_settings` 等内部记录的旁路。
- 值规则：必须是合法 JSON，且不超过 256 KiB；空串、非 JSON、尾随垃圾都会报错。
- 存储沿用 `database::setting` / `database::set_setting`（`settings` 表的 key/value）。`set_setting` 在备份恢复换库期间会丢弃写入，避免写进半恢复的页。
- 单测 5 项：UTF-8 往返、非法键、超限值、非法 JSON、合法 JSON 重复写入以最后一次为准。

### `src/stateStore.ts`：带信封的状态持久化

- 读写格式是 `{ "schemaVersion": N, "value": ... }`；只有 `schemaVersion` 严格相等、且 `normalize(value)` 返回非 null 才认可。
- 读失败（传输异常、JSON 坏、版本不符、结构不符、`normalize` 返回 null 或抛错）一律回退默认值且不抛异常——启动阶段不能因为存档坏掉而崩溃。
- 回退后 `health().fellBack === true`，此时 `save()` 拒绝写入，避免用默认值覆盖真实存档；`reload()` 清空缓存重读，读取成功后恢复可写。`reset()` 是唯一允许覆盖"读失败"状态的路径。
- 并发 `load()` 合并成一次读取；`save()` 先序列化再写，写入失败不会污染内存缓存。
- 传输层由调用方注入（`App.tsx` 把 `state_get` / `state_set` 包成 get/set），模块本身不 import Tauri，因此可以在 Node 测试里用假 transport 完整覆盖。

### `src/growthStore.ts`：快照规范化与完成记录映射

- `normalizeGrowthState`：`schemaVersion` 必须是 1；成长值与完成次数必须是非负整数；精力夹在 `[MIN_ENERGY, MAX_ENERGY]`；阶段以 `stageForGrowth(growth)` 推导为准，读回来的 `stage` 与推导不一致时以推导为准；`appliedEventIds` 只保留非空字符串并裁剪到最近 200 条（`APPLIED_EVENT_ID_LIMIT`）。
- `growthEventFromCompletion`：把 `timer_history` 的一行映射成成长事件。历史行没有主键，所以事件 id 用 `history:<结束时间>:<类型>:<完成秒数>`——同一台机器上足够唯一，重启后重新观察到同一行仍是同一个 id，幂等因此成立。类型 `focus` → `focus_completed`，`short_break` / `long_break` / `break` → `break_completed`。
- `AmbientHistory`：已展示反应键保留最近 20 条，`lastReactionAt` / `lastFocusCompletedAt` 只接受非负有限数。

### 成长面板

- `src/growthView.ts`：把成长快照折叠成只读展示数据。阶段、阈值与阶段内进度全部来自 `growth.ts`（`GROWTH_STAGES` / `STAGE_THRESHOLDS` / `stageForGrowth`），视图层不硬编码阈值；低精力阈值取 `INITIAL_ENERGY / 2`（= 30）；`state` 为 null 时返回安全默认值。
- `src/GrowthPanel.tsx`：受控展示组件，不读时钟、不访问存储、不调 Tauri；成长条与精力条用 `role="progressbar"` 暴露数值，文案取自 `src/lines.ts` 登记表。
- `src/SettingsPanel.tsx`：标签页新增「成长」。设置窗口与桌宠窗口是两个 webview，所以只在切到该页时新建一个不缓存的 `stateStore` 读 `growth.state`，并每 5 秒 `reload()` 一次，跟上桌宠窗口的写入。

### 休息仪式面板

- `src/restRitualView.ts`：把仪式状态机折叠成视图；步骤标题、指引、按钮与结果文案都来自 `restRitualLines`；结果分 completed / ended 两种。
- `src/RestRitualPanel.tsx`：模态键盘契约——打开或状态切换时焦点落在主按钮，Tab 在面板内循环，Esc 在面板内被拦截（不穿透到桌宠窗口的"收起"），卸载时把焦点还给打开它的元素。
- `src/App.tsx`：互动面板里新增「小休息仪式」入口；仪式自己按 1 秒走秒，完成或提前结束只改台词与反应，不写成长、不动计时；`reducedMotion` 时面板不播放浮动动效。

### 首次引导

- `src/onboarding.ts` 是状态机（W1），`src/onboardingView.ts` 负责把 prompt 变成视图：三步介绍（认识伙伴 → 互动一下 → 开始第一轮专注），每步进度等权、每步都可跳过；询问优先级是 `telemetry` → `autostart` → `rating`，各有启动次数与完成次数的门槛。
- `src/OnboardingPanel.tsx`：只有卡片外壳、焦点处理与四个回调；宿主提供 `onEscape` 时，Esc 只收起本轮。
- `src/App.tsx` 的接线：
  - 每次启动只记一次 `launch`（模块作用域标志，避开 StrictMode 重复挂载）；
  - 只在安全时刻弹出：专注进行中、暂停或已完成、有待处理提醒、打盹、全屏、安静时段都不打扰；`in_progress` 且 `launches > 3` 之后不再弹；
  - Esc 只收起本轮、不写任何状态；点「先跳过」才真正 `skip_all`；
  - 末步「开始专注」沿用计时器当前允许的动作；
  - 三个询问只把答案记在本机（`onboarding.state`）；只有「开机自启」会调用 `save_settings` 真正生效，若返回警告（例如系统不允许注册自启）则不记答案，下次还能再问。

### 三态陪伴与环境反应

- `src/companionWiring.ts`：把计时状态、安静时段、presence、待处理提醒汇总成 `decideCompanion` 的输入，再翻译成四个开关 `speech` / `reminder` / `reaction` / `ambient` 与一个三态 `mode`。非法输入遵循 `companion.ts` 的 fail-closed（四个开关全 false），不抛异常。
- `src/ambientWiring.ts`：`ambientCandidate` 只挑选已知字段调用 `evaluateAmbient`，`suppressed` 由陪伴开关决定；`ambientBubble` 只从 `ambientUiLines` 取已登记短句；`rememberReaction` 去重并保留最近 20 条。
- `src/App.tsx`：每秒轮询后评估一次；里程碑反应才展开信息栏，时段反应只闪一下、不主动弹开；播放一次性反应动画前先解除 `renderPaused`，否则动画会在 settle 后停住。

### 渲染计划与 reduced-motion

- `src/renderPlan.ts`：把窗口可见性、计时状态、拖拽、减少动画与空闲时长映射成 `renderScheduler.planRender` 的合法输入；fps、帧间隔与 settle 判定全部委托给调度器，不在这里重写。空闲 settle 阈值是 `IDLE_SETTLE_MS = 60000`。
- `src/reducedMotion.ts`：系统偏好只通过注入的 `matchMediaFn` 读取；设置里的"减少动画"为真时优先。
- `src/App.tsx`：`setRenderPaused(!plan.shouldAnimate)`，用 `data-render-paused` 驱动 CSS 停掉桌宠循环动画；窗口隐藏或空闲 60 秒后不再空转。

## 不变量与安全边界

1. **本地优先**：新增代码没有 `fetch` / `localStorage` / 远程 URL / `eval`（由 `check-gates` 强制，见 [W-B 记录](2026-12-27-night-wave-b.md)）。
2. **不是设置旁路**：`state_set` 只接受三个前缀的键，不能改写设置、计时等内部记录；值必须是 JSON。
3. **读失败不覆盖存档**：回退默认值后 `save` 拒绝写入，只有显式 `reset` 或修复后的 `reload` 才能恢复写。
4. **重复观察不重复计数**：成长事件 id 由历史行内容决定，去重集合最多保留 200 条；重启、轮询重复、窗口节流都不会重复计入。
5. **不惩罚**：成长只由"真正完成"的专注/休息事件改变；跳过、提前结束、时间流逝没有事件，因此不扣成长、不掉阶段。
6. **不打扰**：引导与环境反应在专注中、提醒待处理、打盹、全屏、安静时段一律让路；Esc 永远是非破坏动作。
7. **恢复后重读**：备份恢复换库会发 `timer-changed`，桌宠窗口用 `reload()` 重读三份状态，避免旧内存快照覆盖恢复结果。
8. **文案只来自登记表**：新增用户可见文案登记在 `src/lines.ts` 的 `onboardingUiLines` / `growthUiLines` / `ambientUiLines` / `celebrationUiLines` 里，`validateContent()` 现在是 422 条。

## 自动化验证（写作时实跑）

| 检查 | 命令 | 结果 |
|---|---|---|
| TypeScript | `npm run check` | 通过（`tsc --noEmit`） |
| 单元测试 | `npm test` | 提交 `f476cfe` 时点 **332 / 332** 通过；写作时工作区（含并行开发中的 Wave C 改动）为 **341 / 341**，0 失败 |
| 文案登记 | `npm run check:lines` | `Content table OK: 422 entries checked.` |
| 工程闸门 | `npm run check:gates` | 通过（55 文件 6.36 MB / 25 位角色调色板，详见 W-B 记录） |
| Rust 测试 | `cargo test --manifest-path src-tauri/Cargo.toml` | **67 项通过**，0 失败（含 `state_store` 5 项） |
| 生产构建 | `npm run build` | 通过 |

## 真实环境验证证据

隔离运行目录（仓库外的独立数据目录），预置：

- `timer_history` 一行：`focus / 1500 / 1500 / completed=1`，`ended_at` 为当刻；
- `timer_state` 快照写成 `status=completed`。

然后启动真实 debug 应用，由应用自己通过 `state_get` / `state_set` 写回 SQLite。写作时（2026-12-27 01:00 前后）核对的 `settings` 表行：

```json
growth.state     = {"schemaVersion":1,"value":{"schemaVersion":1,"growth":25,"energy":55,"stage":"sprout","focusCompleted":1,"breakCompleted":0,"appliedEventIds":["history:1798302822:focus:1500"]}}
onboarding.state = {"schemaVersion":1,"value":{"schemaVersion":1,"stage":"in_progress","stepIndex":0,"launches":3,"focusCompleted":1,"firstFocusCompletedAtMs":1798302822000,"askShownAtLaunch":null,"askResponses":{}}}
ui.ambient       = {"schemaVersion":1,"value":{"schemaVersion":1,"seenReactionKeys":["time_of_day_late_night:2026-12-27"],"lastReactionAt":1798302818363,"lastFocusCompletedAt":1798302822000}}
```

- 25 分钟专注对应成长 +25、精力 −5（初始 60 → 55），阶段仍是 `sprout`（`leaf` 阈值是 30）。
- `launches = 3` 是三次启动累加；成长累计仍为 25、`focusCompleted` 仍为 1、去重集合仍只有 1 条——重复启动没有重复计数。
- `ui.ambient` 里的 `time_of_day_late_night:2026-12-27` 说明环境反应在真实应用里命中了"深夜"这一条，并记录了上次反应时间。
- 引导仍停在 `in_progress / stepIndex 0`：验证时没有真人点过三步引导，所以三个询问没有出现（`askResponses` 为空）。这是"没有 UI 交互"的直接结果，不是缺陷。

说明：本轮没有重跑这次验证；以上是读取该隔离运行目录数据库得到的结果，数据库文件没有被本文档修改。

## 未验收项

- **界面目视**：启动真实应用后，Computer Use 的应用访问授权请求超时（用户不在电脑前），没有拿到真实窗口截图。成长页、引导卡、休息仪式面板、庆祝浮层与新的 CSS 只有浏览器无头渲染探针（Chromium headless + 模拟 Tauri internals，产物在被忽略的 `.tmp` 目录）与代码级审查。
- **引导询问分支**：`telemetry` / `autostart` / `rating` 的界面，以及"只在真正生效时才记录答案"的行为，只有单测覆盖，没有在真实窗口点过。
- **休息仪式**：完成、跳过、提前结束在真实窗口没有走完整流程；计时与动画只有单测与探针。
- **备份恢复后的重读**：`timer-changed` → `reload()` 三份状态只有代码与单测，未在真实恢复流程里复跑。
- **深色主题与焦点对比度**：只有 CSS 变量定义与无头截图，没有在真实 WebView2 窗口目测。
- **多显示器与高 DPI**：新增面板与装饰在真实多屏、125% / 150% 缩放下未验收。

## 下一步

1. 等有人能批准桌面访问时补真实窗口截图，按「成长页 / 引导卡 / 仪式面板 / 庆祝浮层 / 深色主题」五张补目视验收。
2. 把引导的三个询问在真实窗口各点一遍，确认"自启未生效就不记答案"的分支。
3. 用真实备份导出与恢复把 `timer-changed` 重读复跑一次，确认恢复后的成长数字与恢复文件一致。
4. 补一次真机补记验证（窗口被节流、跨过 24h、系统时钟回拨），确认 `timer_history` 回看 7 天的补记路径。
5. W-B 遗留的素材缺口见 [W-B 记录](2026-12-27-night-wave-b.md)。
