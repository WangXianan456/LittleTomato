# 2026-12-27 夜间迭代 W-A：把成长与陪伴接成闭环

## 背景

12-25 的 `gaint/wave1` 已经落地八项纯逻辑内核：三态陪伴（`src/companion.ts`）、休息仪式（`src/restRitual.ts`）、首次引导状态机（`src/onboarding.ts`）、成长内核（`src/growth.ts`）、环境反应规则（`src/ambient.ts`）、渲染调度（`src/renderScheduler.ts`）、系统主题解析（`src/appearance.ts`）与角色包格式/校验器（`src/characterPack.ts`）。它们有单测、有明确的输入输出，但用户看不到：没有持久化，没有面板，也没有接线。

本夜第一波（W-A）就是接线：给前端一份可持久化的状态读写能力，把成长、首次引导、休息仪式、三态陪伴与环境反应接进真实窗口，让"真正完成一轮"这件事真的改变桌宠的状态。

相关提交：`19e179d`（起点合并）、`aa263fa`、`ca81fcb`、`c5a3467`、`07f6b2c`、`1802efa`、`8288978`；尾段另有 `280107d`（无障碍修复）、`235ce08`（按需轮询、角色心情滤镜、状态存储恢复期测试）与 `a946d6c`（引导门禁 / 成长同步抽成纯模块）。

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
- 单测 8 项：UTF-8 往返、非法键、超限值、非法 JSON、合法 JSON 重复写入以最后一次为准；尾段补 3 项恢复期行为——备份恢复期间 `set_setting` 会被静默丢弃、恢复结束后写入恢复、恢复另一份数据库不会误丢当前库的写入。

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
- `src/SettingsPanel.tsx`：标签页新增「成长」。设置窗口与桌宠窗口是两个 webview，所以只在切到该页时新建一个不缓存的 `stateStore` 读 `growth.state`，并每 5 秒 `reload()` 一次，跟上桌宠窗口的写入。成长页外层 `<section>` 用 `aria-labelledby="growth-heading"` 关联标题，`GrowthPanel` 新增 `headingId` 入参（外部不传时退回 `useId()`）。

### 休息仪式面板

- `src/restRitualView.ts`：把仪式状态机折叠成视图；步骤标题、指引、按钮与结果文案都来自 `restRitualLines`；结果分 completed / ended 两种。
- `src/RestRitualPanel.tsx`：模态键盘契约——打开或状态切换时焦点落在主按钮，Tab 在面板内循环，Esc 在面板内被拦截（不穿透到桌宠窗口的"收起"），卸载时把焦点还给打开它的元素。尾段补两处：整窗一层透明命中层 `.rest-ritual-backdrop`（`data-hit="0"`），点面板外不再穿透到桌宠/桌面；以及只在挂载期间生效的 document 级 Esc 兜底——点面板外会把焦点留在 body，面板内的 `onKeyDown` 看不到那次按键，兜底按同一语义处理（running → 提前结束，否则关闭）。
- `src/App.tsx`：互动面板里新增「小休息仪式」入口；仪式自己按 1 秒走秒，完成或提前结束只改台词与反应，不写成长、不动计时；`reducedMotion` 时面板不播放浮动动效。

### 首次引导

- `src/onboarding.ts` 是状态机（W1），`src/onboardingView.ts` 负责把 prompt 变成视图：三步介绍（认识伙伴 → 互动一下 → 开始第一轮专注），每步进度等权、每步都可跳过；询问优先级是 `telemetry` → `autostart` → `rating`，各有启动次数与完成次数的门槛。
- `src/OnboardingPanel.tsx`：只有卡片外壳、焦点处理与四个回调；宿主提供 `onEscape` 时，Esc 只收起本轮。尾段补：进度条 `aria-label` 改用登记文案 `onboardingUiLines.progressLabel`（「引导进度」），`aria-valuetext` 用新增的 `stepOf(index, total)`（「第 N 步，共 M 步」）；Esc 除面板内拦截外同样有 document 级兜底，焦点掉到 body 也能关。
- `src/App.tsx` 的接线：
  - 每次启动只记一次 `launch`（模块作用域标志，避开 StrictMode 重复挂载）；
  - 只在安全时刻弹出：专注进行中、暂停或已完成、有待处理提醒、打盹、全屏、安静时段都不打扰；`in_progress` 且 `launches > 3` 之后不再弹；
  - Esc 只收起本轮、不写任何状态；点「先跳过」才真正 `skip_all`；
  - 末步「开始专注」沿用计时器当前允许的动作；
  - 询问目前只外露「开机自启」：`telemetry` 与 `rating` 在仓库里没有可执行的动作（既没有评分入口，也没有遥测实现），门禁的 `allowedAsks` 只放行 `autostart`，其余询问不出界面、不记录。
  - 「开机自启」会调用 `save_settings` 真正生效，若返回警告（例如系统不允许注册自启）则不记答案，下次还能再问；其余询问的答案仍只记在本机 `onboarding.state`。

### 三态陪伴与环境反应

- `src/companionWiring.ts`：把计时状态、安静时段、presence、待处理提醒汇总成 `decideCompanion` 的输入，再翻译成四个开关 `speech` / `reminder` / `reaction` / `ambient` 与一个三态 `mode`。非法输入遵循 `companion.ts` 的 fail-closed（四个开关全 false），不抛异常。
- `src/ambientWiring.ts`：`ambientCandidate` 只挑选已知字段调用 `evaluateAmbient`，`suppressed` 由陪伴开关决定；`ambientBubble` 只从 `ambientUiLines` 取已登记短句；`rememberReaction` 去重并保留最近 20 条。
- `src/App.tsx`：每次状态轮询后评估一次（轮询间隔由尾段的 `polling.ts` 按可见性 / 聚焦 / settle / 动作中决定）；里程碑反应才展开信息栏，时段反应只闪一下、不主动弹开；播放一次性反应动画前先解除 `renderPaused`，否则动画会在 settle 后停住。

### 渲染计划与 reduced-motion

- `src/renderPlan.ts`：把窗口可见性、计时状态、拖拽、减少动画与空闲时长映射成 `renderScheduler.planRender` 的合法输入；fps、帧间隔与 settle 判定全部委托给调度器，不在这里重写。空闲 settle 阈值是 `IDLE_SETTLE_MS = 60000`。
- `src/reducedMotion.ts`：系统偏好只通过注入的 `matchMediaFn` 读取；设置里的"减少动画"为真时优先。
- `src/App.tsx`：`setRenderPaused(!plan.shouldAnimate)`，用 `data-render-paused` 驱动 CSS 停掉桌宠循环动画；窗口隐藏或空闲 60 秒后不再空转。

### 按需轮询（尾段）

- `src/polling.ts`：只做一次的纯决策 `pollDelay(context)`，不读时钟、不调度。优先级从高到低：动作/ IPC 未完成 `busy` → 500 ms；窗口不可见 `hidden` → 5000 ms；渲染计划已 settle `settled` → 3000 ms；可见且聚焦 → 1000 ms、可见但失焦 → 1500 ms。非法或缺失输入回退 1000 ms（`active`），既不会误判成 hidden 把循环饿死，也不会误判成 busy 空转。
- `nextPollState(context, plan)` 只清 `busy`，`hidden` / `settled` / `focused` 原样带过去；调度、取消与清理仍由调用方负责。
- `src/App.tsx` 的接线：`hidden` 取全屏 / 自动隐藏 / `document.visibilityState`，`settled` 取 `renderPaused`，`busy` 取 `acting || polling`，`focused` 取 `document.hasFocus()`；每次刷新后按 `plan.delayMs` 重新 `setTimeout`，刷新开始时先取消待执行的那一次。原来自 1 秒固定轮询改成按需轮询。

### 引导门禁与成长同步的纯模块（W-F）

- `src/onboardingGate.ts`：`gateOnboardingPrompt(input)` 把原先内联在 `App.tsx` effect 里的门禁判断收成一个纯函数。输入是持久化状态、store 是否就绪、本轮是否被 Esc 收起、计时状态/阶段、提醒是否待处理、窗口是否隐藏、安静时段、是否超过"连续 3 次启动"上限、允许外露的询问白名单与 `nowMs`。
- 门禁顺序固定（状态 → store → 本轮收起 → 计时 → 提醒 → 可见性 → 安静时段 → nag 上限 → 询问白名单），结果用稳定的英文 `suppressedBy` 码诊断（`missing_state` / `stores_not_ready` / `dismissed` / `timer_busy` / `reminder_pending` / `hidden` / `quiet_hours` / `nag_limit` / `ask_not_actionable`），不抛异常、不改入参。`quietHoursActive()` 单独导出，支持跨午夜窗口（`start > end`）。
- `src/growthSync.ts`：`growthFromRecords({ current, ambient, records })` 把"最近 7 天完成记录 → 成长事件 → 应用 → 至多一条庆祝"收成纯函数。按 records 给定顺序逐条结算，已应用的 id 跳过；一次同步最多产出一个庆祝（阶段升级优先于首个专注）；只有真正应用了新事件才裁剪去重集合并更新 `ambient.lastFocusCompletedAt`；`applied=false` 时调用方不保存。
- `src/App.tsx` 只剩一次纯调用加"读取 / 保存 / 展示庆祝"的副作用；`allowedAsks` 显式只留 `["autostart"]`，原来那段"非 autostart 直接丢弃"的临时补丁并入模块。
- 两个模块合计新增 **27 项**测试（`onboardingGate` 12 项、`growthSync` 15 项），覆盖注入时钟、坏输入 fail-closed、跨午夜安静时段、幂等跳过与庆祝优先级。

## 不变量与安全边界

1. **本地优先**：新增代码没有 `fetch` / `localStorage` / 远程 URL / `eval`（由 `check-gates` 强制，见 [W-B 记录](2026-12-27-night-wave-b.md)）。
2. **不是设置旁路**：`state_set` 只接受三个前缀的键，不能改写设置、计时等内部记录；值必须是 JSON。
3. **读失败不覆盖存档**：回退默认值后 `save` 拒绝写入，只有显式 `reset` 或修复后的 `reload` 才能恢复写。
4. **重复观察不重复计数**：成长事件 id 由历史行内容决定，去重集合最多保留 200 条；重启、轮询重复、窗口节流都不会重复计入。
5. **不惩罚**：成长只由"真正完成"的专注/休息事件改变；跳过、提前结束、时间流逝没有事件，因此不扣成长、不掉阶段。
6. **不打扰**：引导与环境反应在专注中、提醒待处理、打盹、全屏、安静时段一律让路；Esc 永远是非破坏动作。
7. **恢复后重读**：备份恢复换库会发 `timer-changed`，桌宠窗口用 `reload()` 重读三份状态，避免旧内存快照覆盖恢复结果。
8. **文案只来自登记表**：新增用户可见文案登记在 `src/lines.ts` 的 `onboardingUiLines` / `growthUiLines` / `ambientUiLines` / `celebrationUiLines` 里；尾段新增 `progressLabel` 与 `stepOf()`，`validateContent()` 现在是 427 条。

## 无障碍审查与修复（尾段）

一次独立只读审计（不写代码，只读仓库与无头探针产物）确认 10 条必须修复项，本轮全部落地（提交 `280107d`）：

1. **庆祝浮层自动消失**：键盘用户把焦点移进卡片时暂停 5 秒倒计时（`Celebration.tsx` 的 `onFocus` / `onBlur`，只暂停自己的定时器，不主动抢焦点）；关闭后由 `App.tsx` 的 `focusPet()` 把焦点还给桌宠。
2. **休息仪式 Esc 兜底**：点面板外会把焦点留在 body，面板内的 `onKeyDown` 收不到那次按键，因此补了只在挂载期间生效的 document 级 Esc（running → 提前结束，否则关闭），语义与面板内一致。
3. **引导面板 Esc 兜底**：同样补 document 级 Esc，焦点掉到 body 也能只收起本轮、不写状态。
4. **深色主题强调按钮文字**：深色 `--accent` 是浅鲑色 `#ff9281`，原白字只有 2.09:1；改为墨色 `#252522` 后 7.08:1（`celebration.css` / `RestRitualPanel.css`）。浅色主题白字压 `#c84035` 为 4.77:1，仍达标。
5. **浅色次要文字**：`--muted` 由 `#84766b` 改为 `#6b5b50`，在卡片底 `#fffdf9` 上由 4.32:1 提到 6.38:1（`SettingsPanel.css` / `growthPanel.css` / `growthStats.css` / `celebration.css` / `RestRitualPanel.css`）。
6. **焦点环**：成长页焦点环由 `#bba16c`（2.45:1）改为 `#8a6a1f`（4.97:1），深色主题取 `#f0d18a`（对 `#30302b` 为 8.96:1）。
7. **引导进度条语义**：`aria-label` 改用登记文案 `progressLabel`（「引导进度」），新增 `stepOf(index, total)` 作为 `aria-valuetext`（「第 N 步，共 M 步」）。
8. **仪式面板整窗命中层**：新增透明 `.rest-ritual-backdrop`（`data-hit="0"`）盖住整窗，点面板外不再穿透到桌宠/桌面；面板本体仍是 `data-hit="20"`。
9. **设置「成长」页标题关联**：外层 `<section aria-labelledby="growth-heading">` 配合 `GrowthPanel` 的 `headingId` 入参，标题 `h2` 有稳定 id（外部不传时退回 `useId()`）。
10. **遥测 / 评分询问先不外露**：两者没有可执行动作，`App.tsx` 传给门禁的 `allowedAsks` 只留 `autostart`；文案登记基线随 `progressLabel` / `stepOf` 同步到 427（`tests/lines.test.mjs` 与 `scripts/check-gates.mjs`）。

核对方式：对比度按 CSS 变量取值算相对亮度比（本地脚本，与浏览器无关）；布局与命中层由 `.tmp/night-visual/v2/` 的无头 Edge 探针复核（见 W-B 记录）。**真实 WebView2 窗口与读屏软件未实测**，见"未验收项"。

## 自动化验证（写作时实跑）

| 检查 | 命令 | 结果 |
|---|---|---|
| TypeScript | `npm run check` | 通过（`tsc --noEmit`） |
| 单元测试 | `npm test` | 提交 `f476cfe` 时点 **332 / 332** 通过；本轮尾段在 `235ce08` 上为 **365 / 365**（新增 `polling` 16 项、`characterMood` 8 项与既有 W-C 用例），`a946d6c` 再新增 27 项后实跑 **392 / 392**，0 失败 |
| 文案登记 | `npm run check:lines` | `Content table OK: 427 entries checked.` |
| 工程闸门 | `npm run check:gates` | 通过（55 文件 6.36 MB / 25 位角色调色板，详见 W-B 记录） |
| Rust 测试 | `cargo test --manifest-path src-tauri/Cargo.toml` | **70 项通过**，0 失败（含 `state_store` 8 项，其中 3 项为恢复期行为） |
| 生产构建 | `npm run build` | 通过 |

## 真实环境验证证据

真实 debug 构建 + 隔离运行目录，共复验三次（`D:\Coding\Runtime\LittleTomato-night-e2e`、`-e2e2`、`-e2e3`，均为临时目录、不入库）。每次预置：

- `timer_history` 一行：`focus / 1500 / 1500 / completed=1`，`ended_at` 为当刻（三次分别为 1798302822 / 1798304226 / 1798306188）；
- `timer_state` 快照写成 `completed`（`elapsedMs=1500000`、`remainingSeconds=0`）。

然后启动真实 debug 应用，由应用自己通过 `state_get` / `state_set` 写回 SQLite。三次读回的 `settings` 表行结构一致（下面是第三次的值）：

```json
growth.state     = {"schemaVersion":1,"value":{"schemaVersion":1,"growth":25,"energy":55,"stage":"sprout","focusCompleted":1,"breakCompleted":0,"appliedEventIds":["history:1798306188:focus:1500"]}}
onboarding.state = {"schemaVersion":1,"value":{"schemaVersion":1,"stage":"in_progress","stepIndex":0,"launches":2,"focusCompleted":1,"firstFocusCompletedAtMs":1798306188000,"askShownAtLaunch":null,"askResponses":{}}}
ui.ambient       = {"schemaVersion":1,"value":{"schemaVersion":1,"seenReactionKeys":["time_of_day_late_night:2026-12-27"],"lastReactionAt":1798306184690,"lastFocusCompletedAt":1798306188000}}
```

- 25 分钟专注对应成长 +25、精力 −5（初始 60 → 55），阶段仍是 `sprout`（`leaf` 阈值是 30）。
- 三次的 `growth` 都是 25、`focusCompleted` 都是 1、`appliedEventIds` 都只有 1 条——重启与重复轮询都没有重复计数（幂等成立）。
- `onboarding.state.launches` 三次分别为 3 / 3 / 2：每次启动 +1；第三次目录只启动两次，正好用来核对"重启后 launches 递增、成长数字不变"。
- `ui.ambient` 三次都记下 `time_of_day_late_night:2026-12-27`，且 `lastReactionAt` 早于 `lastFocusCompletedAt`，说明"深夜"这条环境反应在真实应用里命中并落库。
- 引导仍停在 `in_progress / stepIndex 0`：验证时没有真人点过三步引导，所以没有任何询问出现（`askResponses` 为空）。这是"没有 UI 交互"的直接结果，不是缺陷。
- 三次覆盖到 a11y 修复后的构建：第三次（01:29:44）与最终 idle 采样（01:31:58）都跑在 `280107d`（01:28:36）之后重新编译的 debug 产物上（`D:\Coding\Build\Cargo\debug\little-tomato.exe` 时间 01:29:02）。`235ce08`（01:44）与 `a946d6c`（01:54）都晚于这次运行，**没有被端到端复验覆盖**；两者都没有改动 `state_get` / `state_set` 的读写路径。

说明：以上是只读打开隔离目录 SQLite 得到的结果，数据库文件没有被本文档修改；目录本身是临时产物，不随仓库提交。

## 未验收项

- **真实窗口目视**：启动真实应用时 Computer Use 的应用访问授权请求超时（用户不在电脑前），没有拿到真实窗口截图。界面已由 `.tmp/night-visual/v2/` 的无头 Edge 探针二次拍摄（15 张截图、7 份探针 JSON），但它不是 WebView2 的真实合成、窗口边框与 DPI，不能当作目视验收。
- **读屏软件**：焦点落点、Esc 兜底、`aria-valuetext` 等只做了代码审查与无头探针，没有在 NVDA / Narrator 里实际朗读。
- **引导询问分支**：现在只外露 `autostart`，其"写入未生效就不记答案"的行为只有单测覆盖，没有在真实窗口点过。
- **休息仪式**：完成、跳过、提前结束在真实窗口没有走完整流程；计时与动画只有单测与探针。
- **备份恢复后的重读**：`timer-changed` → `reload()` 三份状态只有代码与单测（新增的 3 项 Rust 恢复期测试只覆盖 `state_store` 写入），未在真实恢复流程里复跑。
- **多显示器与高 DPI**：新增面板与装饰在真实多屏、125% / 150% 缩放下未验收。

## 下一步

1. 等有人能批准桌面访问时补真实窗口截图，按「成长页 / 引导卡 / 仪式面板 / 庆祝浮层 / 深色主题」五张补目视验收（无头二次拍摄已完成，缺的是真实 WebView2 窗口）。
2. 在真实窗口点一遍唯一外露的「开机自启」询问，确认"自启未生效就不记答案"的分支；`telemetry` / `rating` 等有真实动作后再放出来。
3. 用真实备份导出与恢复把 `timer-changed` 重读复跑一次，确认恢复后的成长数字与恢复文件一致。
4. 补一次真机补记验证（窗口被节流、跨过 24h、系统时钟回拨），确认 `timer_history` 回看 7 天的补记路径。
5. 在真实屏幕上补读屏软件（NVDA / Narrator）验收：引导卡、休息仪式、庆祝浮层三处。
6. W-B 遗留的素材缺口见 [W-B 记录](2026-12-27-night-wave-b.md)。
