# 2026-10-12 批次 2：完整提醒闭环

依据 `D:\Tomato\LTT\01-GPT-6继续开发任务.md` 的批次 2 执行。本轮把"计时结束"变成用户真正收得到的提醒：Rust 侧提醒服务、延后 5/10/15 分钟、可见/隐藏/全屏三条投递路径、托盘与前端操作。三档提醒强度、声音与安静时段按任务书属于批次 3，本轮不做。

## 实现

### 稳定完成事件 ID 与单条待办

`timer_history` 中 `completed=1` 的行由计时器在完成状态的同一事务里写入，天然只写一次；提醒的事件 ID 直接采用该行 id（`history-<rowid>`）。

`reminder_state` 单行保存 `payload`（当前提醒）与 `last_history_id`（已消费水位）。`Reminders::sync()` 每次 tick 读取最新已完成行，仅当 id 大于水位时才生成提醒并推进水位。因此重复 tick、前端重连、进程重启、同一次完成被多次观察，都不会重复发通知。

迁移 `003_reminder.sql` 建表时把水位初始化为当时的 `MAX(id)`，升级用户的历史记录不会被当成新提醒播报；`load()` 在行缺失时做同样的兜底。新完成事件覆盖旧提醒，即"待处理提醒最多保留最新一条"。

### 延后

`reminder_action(snooze, minutes)` 只接受 5、10、15 分钟，写入 `status=snoozed` 与 `snooze_until_ms` 并清除已投递标记；`timer_history`、统计与已完成记录完全不变。重启后从数据库恢复，到期即再次投递。

### 三条投递路径

`choose_channel(fullscreen, pet_visible, notification_attempted)` 纯函数决定通道：

| 条件 | 通道 | 行为 |
|---|---|---|
| 全屏或演示模式 | `cached` | 只保留最新提醒，不发通知、不弹桌宠 |
| 桌宠可见 | `visible` | 发 `reminder-due`，前端展开信息栏显示同一提醒，不抢焦点 |
| 桌宠隐藏 | `notification` | 发无声音 Windows 通知 |
| 通知已尝试但未成功 | 等待 | 桌宠下次显示时由窗口接管 |

`delivered` 与 `notified` 两个持久化标志保证同一事件只投递一次；通知失败保留 `delivered=false`，不阻塞、不反复重试，等桌宠可见时补投。

全屏检测使用 `SHQueryUserNotificationState`，只把 `QUNS_BUSY`、`QUNS_RUNNING_D3D_FULL_SCREEN`、`QUNS_PRESENTATION_MODE` 视为占用屏幕；查询失败一律按"未全屏"处理，避免丢提醒。`QUNS_QUIET_TIME` 不视为全屏，留给批次 3 的安静时段处理。

### Windows 通知与点击唤回

未打包（便携版）应用发 toast 需要 AppUserModelID，本轮在启动时写入 `HKCU\SOFTWARE\Classes\AppUserModelId\LittleTomato.DesktopPet` 并调用 `SetCurrentProcessExplicitAppUserModelID`。通知走 `tauri-winrt-notification` 的 `Toast`（`sound(None)` 无声音，`on_activated` 点击唤回桌宠）；点击时若正处于全屏则不强制弹窗。

依赖选择说明：没有采用 `tauri-plugin-notification`。它会把整个 Tauri 栈从 tauri 2.11.5 顶到 2.12.2（连带 wry 0.57、tao 0.37、windows 0.62 等约 30 个包），超出本批范围；直接依赖 toast 封装只新增 `windows 0.62` 一族。

### 与计时、托盘的边界

- 提醒服务只读 `timer_history`，不写计时状态；`timer_action` 让计时离开 completed 时清理提醒。
- `Timer::tick` / `action` 的完成语义未改动，"开始下一阶段""跳过"仍走原有命令，没有第二条路径。
- 托盘状态行在有待处理提醒时追加"· 有提醒"，"开始下一阶段"临时变为"处理刚才的提醒"。

## 文件

新增：`src-tauri/migrations/003_reminder.sql`、`src-tauri/src/reminder.rs`、`src-tauri/src/notification.rs`、`src/reminder.ts`、`src/reminder.css`、`tests/reminder.test.mjs`、`scripts/smoke-reminder.ps1`

修改：`src-tauri/src/{lib,commands,tray,windows,database}.rs`、`src-tauri/Cargo.toml`、`src/App.tsx`、`scripts/smoke-windows.ps1`（新增 `-ReminderChecks`）

## 自动验证（全部通过）

- `npm test`：13/13（原 9 项 + 提醒 4 项）
- `npm run check`、`npm run build`：通过
- `cargo test`：32/32（原 19 项 + 提醒 11 项 + 全屏策略 1 项 + 通知文案 1 项）
- `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`：通过
- `npm run tauri build -- --debug --no-bundle`：通过

延后与到期使用注入时钟测试，不依赖真实等待（`snooze_accepts_only_offered_durations_and_accelerates`、`snooze_survives_restart_until_it_expires`）。

## 实机验证

### 投递管线：本机实测通过 23/23

`./scripts/smoke-reminder.ps1` 在真实运行的应用里把"阶段完成"注入到数据库边界，其余全部走应用自身代码（工作线程 sync、通道选择、全屏检测、通知投递、持久化）：

- 数据库迁移到 `user_version=3`；任何阶段完成前没有待处理提醒。
- 可见路径：提醒生成，`delivery=visible`、已投递、未发通知；**界面确有反应——窗口无障碍节点数从 20 增至 40**，说明前端展开信息栏并渲染了提醒面板。
- 同一次完成在随后 4 秒的重复 tick 后仍只有一条提醒、一条完成记录。
- 隐藏路径：`delivery=notification`，Windows 接受通知（`notified=true`），最新完成覆盖等待中的旧提醒。
- 全屏路径：`SHQueryUserNotificationState` 实测返回 2（`QUNS_BUSY`，真实无边框全屏窗口）；提醒被持有为 `cached` 且未发通知；关闭全屏后补投为 `notification`，隐藏的桌宠没有被强制弹回。
- 结束后仍只有一个进程且响应正常。

证据（两次完整运行，均为 23/23）：

- `D:\Coding\Runtime\LittleTomato-reminder-5c55683384e640f0af4050fd2912a39a`
- `D:\Coding\Runtime\LittleTomato-reminder-81f4f54f6b8a4a1abd7dc7ba09ab4665`（最终产物，格式化后重建）

两个目录均含 `reminder.log` 逐条断言记录。

### 未执行：界面手势驱动的端到端检查

`scripts/smoke-windows.ps1 -ReminderChecks` 已编写，但**本机本轮无法执行**。当前是远程桌面会话（`query session`：`rdp-tcp#0 Administrator 2 Active`、`console 4 Conn`），`GetCursorPos` 对普通进程返回 `ERROR_ACCESS_DENIED(5)`，直接后果是：

- 应用的透明穿透依赖 `window.cursor_position()`；读不到光标就不会应用 `ignore_cursor_events`，既有脚本第一条"隐藏信息区穿透"断言必然失败并中止整个脚本；本轮已用临时诊断确认失败原因就是 `failed to get cursor position`，与本次改动无关。
- 屏幕捕获返回"句柄无效"，无法留存截图。
- 无障碍树只能枚举结构、拿不到控件名（一堆空名 Pane），因此无法用 UIA 代替鼠标点击。

需要界面手势的断言（点击开始→等待真实完成→点击"延后/5 分钟"、托盘隐藏、拖动、卡通角色点击等）本轮**未验收**，需在交互桌面环境复跑 `-ReminderChecks`。

构建注意：实机脚本使用的 EXE 必须由 `npm run tauri build -- --debug --no-bundle` 产出。直接 `cargo build` 的产物会去连 `devUrl`（localhost:1420），前端根本不加载，表现为窗口空白、命中区为空。

## 发现的既有缺陷（本批未修改）

在无法读取光标位置的环境里，整个 300×420 窗口矩形都会拦截鼠标点击：穿透状态机在 `cursor_position()` 失败时直接跳过，从未应用 `ignore_cursor_events`。这与本批提醒功能无关，属既有行为，建议纳入窗口批次的修复清单（例如读不到光标时保守放行穿透）。

## 边界与不确定项

- Windows 接受了通知（`show()` 成功、`notified=true`），但**没有肉眼确认 toast 真的显示**：本会话无法截屏。需要在交互桌面复看一次。
- 通知身份写入了当前用户注册表 `HKCU\SOFTWARE\Classes\AppUserModelId\LittleTomato.DesktopPet`（未打包应用发 toast 的前提）；README 隐私段落已补充。
- `QUNS_QUIET_TIME` 不视为全屏：Windows 免打扰时段下 toast 可能被系统抑制，此时提醒仍保留在应用内。
- 投递管线的验证把"阶段完成"注入在数据库边界，未覆盖"点击开始并等待真实 60 秒完成"这一 UI 手势链路（该链路由既有记录与既有断言覆盖，本轮未复跑）。
- 提醒面板与互动面板共用底部同一定位槽位；有到期提醒时会先关闭互动面板。面板显示期间会盖住计时卡的 ↻ 按钮，其行为未变，"跳过"仍可从面板触发。

## 下一步

按批次 3 继续：三档提醒强度、声音、每日安静时段、自定义时长与设置页的提醒入口；并把上面两条既有缺陷（光标不可读时的穿透、免打扰时段）纳入对应批次的修复清单。
