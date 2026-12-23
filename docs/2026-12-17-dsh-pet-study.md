# dsh-pet 拆解与可吸收项（2026-12-17）

对象：[PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet) v0.4.14，一个 Electron + Cordis 的成熟桌宠（741 个源文件，100+ 段透明动画，带语音、待办、笔记、余额、工作状态联动）。本轮只读拆解，不做功能对齐。

## 一、六个关键设计差异

### 1. 屏幕几何用「谓词」，我们用的是「外接矩形」

它的活动区不是所有屏幕的包围盒，而是**逐屏 work_area 的并集判定**（`src/shared/displays.ts`）。抛掷时逐屏做 AABB，越界时用「完整面板」向外探 1px：探到还有屏就放行跨屏，探不到才反弹（`src/shared/physics/throw.ts` 的 `throwSpace` / `throwStepRegion`）——必须用面板而不是工作区，否则任务栏夹在屏缝时接缝会被当成墙。身体中心落进屏与屏之间的空洞时取最近屏（`nearestIndex`）。注释里写明实测过「右倒 T 双屏近 1/4 是空洞」。

我们的 `place()` 把所有屏幕求 min/max 得到一个包围盒再 clamp。**包围盒里包含空洞**：双屏错位摆放时，窗口可以停在空洞里，用户看不见也抓不到。

### 2. Windows 前台锁：后台进程叫不动自己的窗口

`src/host/reveal.ts` 把坑记全了：宿主是后台进程，`SetForegroundWindow` 会被前台锁拒绝；`show()` 对已可见窗口是空操作，只有从最小化 `restore()` 才带得起来。唯一稳定的做法是把激活交回 shell——`explorer.exe <exe>`（协议处理器即宿主自己），第二实例转给首实例再 restore + focus，**前台权限由 shell 转交**。

三个附带的硬约束：必须用 explorer 而不是 `cmd /c start` 或 PowerShell（后者是宿主的子进程，继承不到前台权限）；必须给绝对路径（启动器注入过的 PATH 未必有 `C:\Windows`）；必须 `detached` 且没有控制台（explorer 只在无控制台时才把参数当协议转发）。

我们上一轮的通知点击直接调 `show()` + `set_focus()`，在前台锁下大概率只让窗口出现、不会真的到前台。

### 3. 运动是真物理，我们是 CSS 过渡

`src/shared/physics/` 约 400 行纯函数：状态只有 `{x, y, vx, vy}`，半隐式欧拉积分，dt 取 rAF 差值并钳到 50ms（后台标签恢复的巨帧不会把宠物打飞）；按位移拆 8px 子步防穿透；四边共用一套接触求解，法向按恢复系数反弹、切向按摩擦衰减，法向速度低于 40 直接归零以消除贴面抖动；拖拽跟手是另一套过阻尼弹簧（K=200 / C=30），松手才切入抛掷；松手速度用 150ms 窗口的首末点定方向、端点均值与峰值加权、再叠末段加速增益，低于 500px/s 或停顿超过 150ms 判原地放下。

参数全部可调（`assets/config.jsonc` 的 `physics`：gravity 1400、restitution 0.78、groundFriction 2.5、throwPower 1.0、petCollision、flightTilt…）。

### 4. 动画是数据驱动的资产池，不是代码里的 CSS 类

`config.jsonc` 的 `animations` 是一张**名字表**：`idle` / `turn` / `drag` / `clicks` / `impacts` / `moves` / `sleep` 各自是动画名数组，等概率抽取。`moves` 还带每段移动动画的参数：`minDist` / `maxDist` / `margin` / `leadSec` / `tailSec`，距离以基准宠物宽 462px 为准、运行时按实际尺寸等比缩放。

`leadSec` / `tailSec` 是实战细节：动画首尾各有几秒原地不动的入戏/收尾，移动位移必须**跳过**这两段，否则宠物的脚不动、身体在滑。

加一个新动作 = 加一个视频 + 在表里写个名字；我们的加动作要改 CSS 和 TSX。

### 5. 提醒是「节奏 + 五道闸门」，我们是「一次性投递 + 延后」

`src/host/todo/policy.ts` 的 `AHEAD_STEPS`：距到期 7 天内才开口，24h → 12h → 4h → 1h → 20m → 5m 逐档加密；逾期 1 天内每 30 分钟、一周内每 6 小时，`OVERDUE_STOP_MS`（7 天）后彻底停。一拍只挑一条，气泡 15 秒。

闸门在 `src/host/plugin/loops.ts`：页面不可见 / 桌宠不显示 / 锁屏 / 睡觉 / 没有端在线 → 不生成。而且**区分「跳过是否推进计时」**：锁屏与睡觉**不推进**（醒来立刻补一句），页面不可见**推进**（回来重新等满周期）——否则恢复后会连珠炮。

我们的提醒只有「一条待办 + 延后 5/10/15」，没有节奏、没有「用户在不在看」的判定。

### 6. 文案有长度契约，工程有静态闸门

文案在链路层硬截断而不是靠提示词：`TASK_TEXT_MAX=40` 并断言「永不超过 41 码点」、`TARGET_DISPLAY_MAX=20`、`REMINDER_TEXT_MAX=18`。台词是结构化表 + 模板插值（`src/host/tool-detail/copy.ts`），未知工具只给氛围句、复合命令一律不猜。

工程化：`check-import-cycles.mjs`（只算运行期依赖边）、`check-openapi.mjs`（文档每条路径必须真实存在）、`prepack-check.js`（素材健康、母版误入包、memes 键与图片对齐、体积上限），`prepack` 串成一条链，任一失败阻断发布。日志统一落 `logs.txt`，批量写、1MiB 截断、令牌脱敏。

## 二、本轮已吸收并落地

### 多屏空洞感知的放置

`src-tauri/src/windows.rs` 新增 `Area` / `has_grab_strip` / `covered` / `keep_reachable`：逐屏判定，只要宠物在**某一块屏上还留有 24×24 的抓取条**就保持原位置；否则拉到重叠最多的那块屏，完全没有重叠时取最近屏，再只在该屏内 clamp。屏幕比窗口还小时不会 panic。

6 项单元测试覆盖：屏内不动、跨缝不动、悬在边缘不动、丢到天外拉回、错位双屏的空洞不允许停、负坐标左屏、小屏不 panic。比原来的外接矩形 clamp 严格更强，且不影响「拖到哪就在哪」。

### 前台锁安全的唤回

新增 `windows::reveal()`：用 `%SystemRoot%\explorer.exe`（绝对路径、`DETACHED_PROCESS`、无控制台）重新拉起自身 exe，由 shell 转交前台权限，第二实例退出、单实例插件把请求转回本进程执行 `show()`；spawn 失败则回落到原来的 `show()`。通知的 `on_activated` 改为先发 `reminder-due`（让信息栏先展开）再 `reveal`。

实机验证（本机）：应用可见 → `WM_CLOSE` 隐藏 → `explorer.exe <exe>` → 窗口重新可见，**始终只有一个进程**，且用户真实数据目录 `%LOCALAPPDATA%\com.littletomato.desktop` 的文件数与时间戳均未变化（中继实例在依赖数据之前就退出了）。

**未验收**：前台锁解除后窗口是否真的到最前——本机是远程桌面会话，`GetCursorPos` 被拒、无法截屏，需要在交互桌面复看。

## 三、建议的吸收路线（按投入产出比）

| 优先级 | 项目 | 参考 | 投入 | 收益 |
|---|---|---|---|---|
| 已做 | 空洞感知放置、前台锁唤回 | `displays.ts` / `reveal.ts` | 小 | 修真实缺陷 |
| 已做 | 提醒节奏（两次温和追加 + 停止线）+ 锁屏/休眠闸门 | `todo/policy.ts` / `loops.ts` | 小 | 见 [提醒节奏记录](2026-12-17-reminder-cadence.md) |
| P1 | 提醒节奏纯函数（逐档加密 + 逾期衰减 + 停止线） | `todo/policy.ts` | 小（1 天） | 已落地（简化为两次追加） |
| P1 | 「是否打扰」闸门（锁屏/睡觉/全屏/无端在线 + 是否推进计时） | `loops.ts` | 小 | 已落地（锁屏/休眠已并入暂不打扰） |
| P2 | 运动换成真物理（半隐式欧拉 + 子步 + 接触求解 + 松手估速） | `shared/physics/*` | 中（2–3 天） | 已落地，见 [真物理记录](2026-12-17-physics.md) |
| P2 | 文案表 + 长度契约 + 校验器 | `tool-detail/copy.ts` | 中 | 已落地，见 [台词表记录](2026-12-17-copy-lines.md) |
| P1 | 提醒强度 / 提示音 / 安静时段做成设置 | `todo/policy.ts` / `loops.ts` | 小 | 已落地，见 [提醒策略设置](2026-12-20-reminder-policy.md) |
| P3 | 工程闸门（素材白名单、体积上限、依赖环检查、CI） | `prepack` 链 | 小–中 | 防只在产物里出现的漏发 |
| P3 | 睡眠/免打扰作为一等状态（所有交互回一句固定台词） | `sleep-machine.ts` | 小 | 批次 3 的安静时段 |

## 四、明确不照搬

- **WebM alpha 的 A/B 双视频管线**：它的素材是 640×360 VP9-alpha，浏览器与 Electron 都实测透明；Tauri 的 WebView2 在 alpha 上有差异，且 Safari/WKWebView 黑底，成本高于收益。我们继续用分层 SVG/PNG 骨架 + CSS。
- **Electron 主进程强制 `force-device-scale-factor=1` 再按主屏补偿**：Tauri 没有对应开关，只能一窗一宠 + `set_position`。
- **100+ 段动画资产与 44KB 的单体 config.jsonc**：它的内容量对应的是「住在 DSH 里、什么都能干」的宠物；我们的产品边界是番茄钟 + 温和提醒，配置应保持可枚举、可校验，不要膨胀成万能配置。
- **余额、待办、笔记、语音、农历**：都属于另一个产品的功能面，不在本项目范围内。

## 五、结论

它最值得学的不是某个功能，而是三条工程判断：**几何必须用谓词逐屏判定**、**跨进程的窗口激活只能交给 shell**、**行为参数与内容必须数据化并配静态校验**。前两条本轮已落地，第三条是后续批次的主线。
