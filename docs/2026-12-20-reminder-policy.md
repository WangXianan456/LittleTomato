# 2026-12-20 提醒策略：强度、提示音与安静时段

承接 [提醒节奏与打扰闸门](2026-12-17-reminder-cadence.md)。之前“两次追加、5/15 分钟、静音”都是写死的；这一轮把提醒策略做成设置，并补上设置页的「提醒」标签页。

## 设置模型

`settings` 新增五项（Rust 侧 camelCase，旧数据缺字段时用默认值）：

| 字段 | 默认 | 含义 |
|---|---|---|
| `reminderStyle` | `standard` | 提醒强度：`gentle` / `standard` / `strict` |
| `reminderSound` | `false` | 提醒时是否播放提示音 |
| `quietHours` | `false` | 是否启用安静时段 |
| `quietStartMinutes` | `1320`（22:00） | 安静时段开始，当天分钟数 |
| `quietEndMinutes` | `420`（07:00） | 安静时段结束 |

Rust 与前端都做校验：时间必须是 0–1439 的整数；开启安静时段时开始与结束不能相同。`deny_unknown_fields` 保留，非法枚举值仍会被拒绝。

## 行为

### 提醒强度

`nag_delays(style)` 决定首次投递之后还会追加几次：

| 档位 | 追加间隔 | 追加次数 |
|---|---|---|
| 温柔 | 10 分钟 | 1 |
| 标准 | 5 分钟、再 15 分钟 | 2 |
| 严格 | 3 分钟、再 8 分钟、再 15 分钟 | 3 |

所有档位都是有限次数，且“延后/跳过/知道了”在任何档位都可用；严格档不会抢占全屏焦点。延后仍会取消已排期的追加，且不重新获得追加预算。

### 安静时段

- 判定用本机当前时间（Windows `GetLocalTime`），支持跨午夜：`22:00–07:00` 在 `23:30` 与 `06:59` 为安静、`07:00` 起恢复；开始等于结束视为未开启。
- 安静时段内，提醒与全屏/锁屏走同一条“持有”路径：不弹窗、不发通知、不播放提示音，也不计入投递次数。
- 安静时段结束后，下一条 tick 就会补投最新提醒；如果桌宠收着就补发通知，显示着就在窗口里呈现。
- 设置每个 tick 从数据库重新读取，改安静时段或强度无需重启。

### 提示音

- 收起时用 Windows 通知声音：`reminderSound` 为真时给 toast 设置系统默认声音，否则保持静音。
- 桌宠可见时由前端用 Web Audio 合成一段两声部的轻柔提示音（660Hz → 880Hz，约 0.5 秒），不引入任何外部音频素材；浏览器自动播放限制或没有音频设备时静默失败，不影响提醒。
- 音频上下文如处于 suspended 会先尝试 `resume()`；播放结束后关闭上下文。

### 设置页

新增「提醒」标签页：提醒强度下拉框、提示音开关、安静时段开关，以及开始/结束的 `<input type="time">`。时间字段在草稿中允许空字符串作为编辑中间态，但保存前校验必须填成合法时刻；关闭安静时段时时间输入变淡，但仍可调整。

## 文件

新增：`src/sound.ts`、`docs/2026-12-20-reminder-policy.md`

修改：`src-tauri/src/{settings,reminder,lib,notification}.rs`、`src-tauri/Cargo.toml`（增加 `Win32_System_SystemInformation` 以调用 `GetLocalTime`）、`src/settings.ts`、`src/SettingsPanel.tsx`、`src/SettingsPanel.css`、`src/App.tsx`、`tests/settings.test.mjs`、`scripts/smoke-reminder.ps1`、`CHANGELOG.md`、`README.md`

## 验证

- `npm test`：**32/32**（新增安静时段边界/时间换算测试）
- `npm run check`：通过
- `cargo test`：**45/45**（新增 `each_style_has_its_own_finite_follow_up_budget`、`reminder_policy_defaults_validate_and_roundtrip`、`quiet_hours_wrap_past_midnight`）
- `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`：通过
- `npm run tauri build -- --debug --no-bundle`：通过
- `./scripts/smoke-reminder.ps1`：**34/34**，新增断言覆盖安静时段持有、结束后补投、以及严格档 180 秒排期
- 实机证据（两次完整运行，均 34/34）：`D:\Coding\Runtime\LittleTomato-reminder-67e105d2e30149ebaadabb574483ef2b`、`D:\Coding\Runtime\LittleTomato-reminder-9c3faed8227248c0bbae5aa4dcf77978`（`reminder.log` 含逐条断言）

## 边界与未验收

- 当前会话是远程桌面，设置面板的“提醒”标签页**没有做视觉截图验收**；Rust/前端校验与布局逻辑只经过类型检查、单元测试和 `tauri build`。
- 提示音只验证了代码路径和类型，**没有实际听到声音**；不同机器/音量下 Web Audio 是否被 WebView2 自动播放策略拦截需要实机确认。
- 安静时段依赖本机本地时间，跨时区、手动改系统时间后不会重新计算已排期的 `next_nag_at_ms`；只影响下一次投递判定。
- 修改提醒强度只影响之后发生的投递与排期，不会重排已经排好的下一次追加。
- 没有单独的“声音总开关 / 提醒音分类开关 / 音量”；当前只有 `reminderSound` 一个开关。
- 没有做“性格选择占位入口”；安静时段与强度都不阻止用户手动开始/继续计时。
