# 2026-12-25 调研浓缩：技术选型、原创生产与性能目标

> 仓库内决策证据｜数据截点：2026-12-25｜范围：渲染选型与许可、原创生产管线、物理/交互、AI 分层、性能目标（未实测）、更新/签名、路线与证据边界。
> 约束（原报告）：Tauri 2 + WebView2、Windows 10/11、低资源占用、开源分发、百万级用户。
> 标注：【事实】=原报告可回链官方/一手来源；【推断】=基于事实的分析；【建议】=原报告行动建议；【待验证】=未实测或证据不足。许可摘要不是法律意见，发布前须法务复核。
> 方法与口径：官方文档/许可原文、npm/Unpkg/jsDelivr 元数据；检索服务当日不可用（HTTP 402），改官方站点直取；未在目标机跑基准，全部性能数字均为建议验收目标；版本为调研日可得版本。

## 0. 结论先行（原 §0）

- 【建议】**主线 = 保留并抽象现有 CSS/SVG/PNG 纸偶 + 引入 Rive 2.61.0 做主角表现层试点**。先评估 `@rive-app/canvas-lite`（无文字/布局/音频/脚本/矢量羽化）；需要这些能力再用 `@rive-app/canvas`。
- 【事实】Rive 运行时 MIT，但编辑器是专有订阅：Free 导出带 Rive splash、限 3 个协作文件；Cadet $17/席/月（年付 $108/席/年）才去 splash；Lottie 导入仅 Enterprise。
- 【建议】若接受不了编辑器成本或要求“动画源可用开源工具编辑”，退路是 PixiJS 8 + 自研或 DragonBones 绑定，或继续 CSS/SVG。不要把 Rive 宣传为“全开源”。
- 【事实】Live2D Cubism SDK 不是 OSI 开源：Core 专有、发布需 SDK Release License；个人/小规模通常豁免，但 Expandable Application 需事前审批。Spine 运行时/编辑器也是非开源许可。默认排除 Live2D/Spine。
- 【事实】Lottie 是时间轴关键帧生态，不是骨骼/IK/状态机；`lottie-web`/`dotLottie-web` 运行时 MIT，适合过场/表情贴纸，不适合主角持续注视/口型/拖拽。Lottie、PixiJS、Three.js 不进 MVP；Three.js 只做长期 3D 皮肤选项。
- 【待验证】“PixiJS 自带 Puppet v8”未在 PixiJS 8.24.0 官方文档或 npm 包找到；不能当作出选型前提。
- 【建议】AI 默认关闭：L0 本地脚本永远可用，联网/麦克风/摄像头逐层 opt-in。性能目标全部未实测。

## 1. 渲染选型与许可（原 §1）

| 方案 | 关键事实（许可/体积） | 结论 |
|---|---|---|
| 现有 CSS/SVG/PNG 纸偶 | 自有代码，素材另授权；SVG 滤镜/路径重绘贵；无内置休眠 | 保留为默认/回退与轻量皮肤 |
| Rive 2.61.0 | 运行时 MIT；编辑器专有；canvas-lite 707KB→222KB、canvas 1728KB→567KB、webgl2 2179KB→648KB（官方 brotli 压缩 WASM 主体） | 推荐主角试点；必须 `enableSettling` |
| Lottie：lottie-web 5.13.0 / dotLottie-web 0.85.0 | 播放器 MIT；lottie.min 305.7KB（light 168.4KB、canvas 266.1KB）；dotLottie WASM 1.22MB + JS 167.6KB（未压缩） | 仅过场/贴纸，动态 import |
| PixiJS 8.24.0 + 自研 mesh/绑定或 DragonBones（MIT） | pixi.min.mjs 920.5KB（未压缩）；Spine 插件仍需 Spine 许可 | 不用 Rive 时的替代，不是首选；自研成本高 |
| Spine 4.3 | 非开源：Runtimes + Editor License；发布者未持有效 Editor 许可并遵守其第 2 条时，终端用户需自购 Editor | 不用于开源默认 |
| Live2D Cubism 5 Web SDK | Core 专有；个人/小规模（年销 <1000 万日元）通常豁免；Expandable 需审批；不得按开源方式发布 SDK 代码 | 高法律摩擦，默认排除 |
| Three.js 0.188.0 | MIT；three.core.js 1.50MB + three.module.js 675KB（未压缩） | 长期可选 3D 皮肤，非 MVP |

> 体积口径不同：Rive 是 brotli 压缩后的 WASM 主体，其余是 npm 包内未压缩文件，不可直接横比。表现力/性能/管线判断含【推断】。

- 【事实】Rive 支持骨骼、网格、权重、IK/距离等约束、状态机、数据绑定、监听/事件；矢量+位图混合；可导入 SVG/PSD/图片/字体/音频。`.lottie` 导入仅 Enterprise，官方称导入只是起点、需重建简化。
- 【事实】`enableSettling: true`（v2.52+ 引入，Web v2 默认关闭）：settled 后停止推进/绘制，不再请求动画帧。对本项目是硬性要求。
- 【事实】Rive 编辑器是专有 SaaS；`.riv` 编辑依赖其工具链（Rive CLI/RML）；截至调研日未确认有成熟独立的开源 `.riv` 编辑器。需保留 PSD/SVG 源与可复现构建流程。
- 【建议】抽 `CharacterRenderer` 接口（mount/play/setParam/setGaze/setMouth/pause/destroy），SVG 与 Rive 各实现；Rive 初始化失败/低端机/减少动画时回退 SVG；React 不逐帧 setState（用 ref + cleanup）；物理只更新少量参数。
- 【建议】选型定格：`@rive-app/canvas-lite@2.61.0`，单 `.riv` ≤2MB，编辑器预算 1–2 个 Cadet 席位；Lottie 仅动态 import：开场、节日彩蛋、一次性庆祝。
- 【待验证】PixiJS 官方 v8 文档与 8.24.0 npm 包（含 `skills/` 参考）未列 Puppet；官方 Mesh 指南提供 MeshSimple/MeshRope/PerspectiveMesh。Puppet 若存在，按自研/第三方组件重新评估许可与维护。

## 2. 原创角色生产管线（原 §2）

- 【建议】分层：按 320–600px 显示尺寸设计；z 轴拆后发/身体/前发/双臂/眼睛（开/闭/半闭）/眉毛/嘴（闭/小开/大开/圆）/腮红/配饰/影子；被遮挡处补画；关节留 8–16px 重叠；统一锚点、命名、sRGB。
- 【事实】Rive 支持 PSD/SVG 导入；骨骼可驱动变换/矢量顶点/位图网格；Auto-Weights 支持 1–4 根骨影响；支持 IK、距离/旋转/缩放/变换约束、Joystick、状态机、Data Binding。
- 【建议】绑定：眼睛/嘴用 Joystick 或独立参数；头发/尾巴用 3–6 节骨链 + 权重；身体做 squash/stretch；状态机切 idle/blink/gaze/拖拽/抛掷/落地/说话/睡觉；Data Binding 暴露 gaze XY、mouthOpen、mood，并用 schema 校验参数名。
- 【建议】物理不全塞进 Rive：Rive 负责形变与混合，Verlet/抛掷/窗口坐标仍由 TS 控制，Rive 只接收最终参数，避免两套物理打架。
- 【建议】导出校验：`.riv` 进 CI 后用 headless Chromium 播放截图/录制，检查尺寸、帧率、内存；保留 PSD/SVG 源与 `.rev` 备份（Rive CLI）。正式发布不用带 splash 的 Free 导出；上线前确认分发/署名条款与席位。
- 【事实】Live2D 自动化的边界：Auto Mesh 按 alpha/点密度布点；Auto Deformer 适合正面站立人型，官方明示 Q 版/二头身、大角度、叉腰/举手会降精度，动物不适合；Auto Sway/Auto Face 只覆盖有限类型。对 Q 版番茄，可用表情/视线/口型/头发二级运动仍需手调，不等于零美术成本。
- 【事实】Sozi 是 SVG 演示播放器（MPL-2.0），不是骨骼/网格绑定工具；Inkscape/Krita 做分层清稿；Blender（GPL）可做 3D 或 2D 纸偶分件渲染，输出素材授权由你决定（第三方素材/字体许可仍需遵守）。
- 【建议】零预算路径：Inkscape/SVG 分件 + Canvas2D 或 PixiJS Mesh + 自研 2D 骨骼（3–5 根骨、2D 变换、距离约束）、Sprite 图集/换眼换嘴；成本是工程时间。
- 【建议】AI 图→可动画角色：A（首选）AI 只做概念/配色/局部素材，分区生成或人工分层，SAM/rembg 类抠图、Inpaint 补遮挡，Krita/Inkscape 清边，再进 Rive/PSD；B 一次性动作用 Sprite 图集；C Blender 低模烘焙 2D 序列。不要期待“一张 AI 图→自动分层→自动绑定→完美动画”。
- 【建议】质量门槛：轮廓不出框、接缝不露底、眨眼不跳、头发不穿脸、口型同步、抛掷落地无状态跳变、1080p/150% DPI 不糊；每个动作在 8GB 内存/核显参考机至少 5 分钟不抖不热降。
- 【事实】美国版权局：版权保护以人类作者为前提，单纯提示词不足以构成作者，人的选择/编排/修改才可能受保护。【建议】保留提示词、模型/版本、生成日期、人工修改记录与源文件；与画师/配音签归属与声音授权；不用未授权动漫角色/名人肖像/音色；AI 语音按深度合成/生成式 AI 规则标识。
- 【建议】素材许可：项目原创角色默认 CC BY 4.0 或与代码同许可（须与贡献者确认）；第三方字体（优先 SIL OFL 子集）、图标、音效、语音模型逐个登记；不用非商用模型的产出做商业版本；建 AI 可商用模型白名单。

## 3. 物理与交互（原 §3）

- 【建议】头发/尾巴/披风：1D Verlet 链，每链 4–12 节点，固定步长 1/60（或 120），距离约束迭代 2–4 次，阻尼 0.97–0.995，节点总预算 ≤60；与身体圆/胶囊碰撞；窗口快速移动时注入惯性；速度低于阈值 0.5s 后 sleep；层次多时可用 2D 小网格 6×6。
- 【建议】身体/抛掷：轻量弹簧-阻尼（位置+速度，子步 ≤16ms），不上完整刚体引擎；用最近 80–120ms 指针位移估速度（限幅 2–3k px/s），松手后重力约 1800 px/s²、弹性 0.35–0.55、摩擦 0.8；边界取 `Monitor::work_area()` 而非整屏；落地做 squash/stretch。
- 【建议】抛掷由窗口位置驱动：物理积分在 TS，每帧只一次 IPC `set_position`，Rust 只执行；不要每帧多次 IPC 或走 React。【推断】Win10 DWM 60Hz 窗口移动可能抖动；若实测不合格，改为大透明窗口内移动精灵，或 30–45fps 并加阻尼；必须做慢机降级。
- 【建议】视线：Rust 提供全局 `cursor_position`（桌面坐标）→ TS 转窗口相对 → 死区 → 限幅 → [−1,1]；指数平滑（时间常数约 80–120ms）+ 偶发扫视；只在窗口可见且附近时 30–60Hz 采样，不用全局鼠标钩子。
- 【建议】眨眼/呼吸/待机：随机眨眼（2–6s，偶尔双眨）；呼吸相位独立于 30fps 上限；减少动画时切静态/低频眨眼或全静止。
- 【建议】口型：TTS 输出 PCM/WAV → WebAudio → `AnalyserNode` 时域 RMS → 平滑 → mouthOpen；精确 viseme 可用 SAPI viseme 事件或离线音素时间轴。天气默认关闭，开启只传粗粒度城市、缓存 ≥1h；系统事件用 Win32 信号，不记录窗口标题历史。
- 【事实】Tauri 2.13.1 窗口配置支持 transparent/alwaysOnTop/skipTaskbar/shadow/focus/visible；Windows `noRedirectionBitmap: true` 可避免透明窗口创建时白闪。【建议】`transparent:true, decorations:false, shadow:false, skipTaskbar:true, alwaysOnTop:true, visible:false`，前端就绪后 `show()`；不抢焦点与透明背景需实测。
- 【事实】`Window::set_ignore_cursor_events(true)` 让整个窗口忽略鼠标；`cursor_position()` 返回桌面坐标；`Monitor::work_area()` 给物理像素工作区。【建议】默认 ignore=true；前端上报命中区（多边形/alpha mask/圆/矩形）；Rust 在窗口可见且光标附近约 30Hz 轮询，命中时 set_ignore_cursor_events(false) 并带 2–4px 滞回；离开/松手恢复 true；拖拽期间强制 false，松手延迟 50–100ms 再判定。
- 【建议】ignore=true 时不要等 DOM mouseenter（事件根本不会进 WebView）；Win32 `WM_NCHITTEST`→`HTTRANSPARENT` 像素级命中需子类化/with_webview，维护风险高，先用轮询；轮询只在可见时开启，隐藏即停。
- 【建议】多屏/高 DPI：Windows 位置是物理像素，配置 x/y 是逻辑像素；`Monitor::position()` 可能为负；用 work_area 夹取；跨屏拖动重新取显示器与 scale_factor；WebView 按 devicePixelRatio 重设 canvas/位图（上限 2x）；DPI 变化后重算命中区；不要假设主屏 (0,0) 或 1920×1080。
- 【事实】全屏隐藏用 `SHQueryUserNotificationState`：`QUNS_BUSY`、`QUNS_RUNNING_D3D_FULL_SCREEN`、`QUNS_PRESENTATION_MODE`、`QUNS_NOT_PRESENT` 暂停并隐藏；`QUNS_ACCEPTS_NOTIFICATIONS` 才显示。【推断】它是通知适宜性启发式，不是全屏 API：无边框全屏游戏、多屏一角全屏可能漏判；建议加前台窗口矩形 vs 所在显示器矩形；`QUNS_APP` 不应当作全屏；多屏策略需定义。
- 【建议】锁屏/解锁用 `WTSRegisterSessionNotification` + `WM_WTSSESSION_CHANGE`，注册在 HWND 上，用完注销；锁屏暂停渲染/轮询，解锁后重新校验显示器与可见性。置顶是 topmost 带，压不住全屏独占/其他 topmost/UAC；全屏检测+隐藏优先于硬顶；提供置顶开关与“仅当前桌面”。
- 【建议】隐藏/最小化：显式 `pause()`（Rive pause + enableSettling），停 rAF/物理/轮询/定时器；`visibilitychange` 只作兜底（WebView2 隐藏节流不可假设）；托盘恢复只 show 不重建 WebView。透明窗口：全透明区不放可聚焦 DOM，show 前先渲染首帧；检查缩放/RDP/混合 DPI 白边黑块。
- 【建议】启动/恢复：单实例插件；持久化位置与状态；`RegisterApplicationRestart` 只能提示重启且运行不足 60 秒的进程不会重启；不承诺静默自愈，持久化计时即可。

## 4. AI 分层、语音与隐私（原 §4）

- 【建议】分层：L0 本地脚本（时间/日历/习惯/预设台词，永远可用）→ L1 云对话（可选、流式）→ L2 本地小模型（可选下载）→ L3 语音输入/输出（可选）。默认只开 L0；任何联网/麦克风/摄像头显式开关，首次说明数据去向。
- 【事实】`llama.cpp` MIT；Qwen3 权重 Apache-2.0。【建议】可选下载 Qwen3-0.6B/1.7B 级 GGUF Q4（约 0.4GB/1GB 量级，需实测）；8GB 内存本加载 1.7B 会挤占 WebView2，默认关；本地生成达不到 8 tok/s 不作主对话。
- 【建议】云对话：Rust `reqwest` SSE 经 Tauri Channel 逐 token；连接 3s、首 token 8s、空闲 15s、总 45s；max output 256–512 token；首 token 前失败重试 1 次，部分输出后不重试；连续 3 次失败熔断 5 分钟→本地台词；取消要立即中止。系统提示 <1k tokens、摘要 ≤500 tokens、历史截断、缓存、每日预算（如 30 轮/50k tokens）；服务端限流；绝不把共享 API key 打包进前端；用户 key 进 Windows Credential Manager（DPAPI），日志脱敏。
- 【事实】Windows SAPI 5 / WinRT TTS 可免随包分发；中文音色取决于语言包，音质一般但零体积、离线；SAPI 可输出内存流再用 WebAudio 取包络。【建议】MVP 默认系统 TTS，提供关闭语音与按住说话。
- 【事实】`whisper.cpp` MIT，OpenAI Whisper 代码/模型 MIT；按住说话（全局热键）而不是常开麦：VAD→16k 单声道→tiny/base 量化模型（约几十到 ~150MB 量级，需按版本实测）；首字延迟目标 <1.5s。`openWakeWord` Apache-2.0，但误唤醒/耗电/隐私成本高，默认关。
- 【事实】`piper-tts 1.9.2` 为 GPL-3.0-or-later，win_amd64 轮子约 34.8MB；音色模型各有许可。【建议】若集成，作为可选、独立进程/独立下载的语音包并按 GPL 提供对应源码；或选 `sherpa-onnx`（Apache-2.0）；默认 SAPI，不把语音模型塞进基础包。
- 【建议】端侧“情绪”优先文本情绪（可选 ONNX Runtime，MIT；模型权重逐个核许可）+ FSM（饿/困/被摸/被抛）；摄像头表情识别不做默认；行为习惯用本地上下文 bandit/时间分桶/EMA，Rust + SQLite，可解释、可重置、可导出，不为此引大模型。
- 【建议】隐私默认：不采集、无账号、本地 SQLite；遥测 opt-in、匿名、采样，永不上传对话/语音/剪贴板/屏幕/按键；可查看/删除/导出数据；云请求前明示发送内容/对象/保留期；不上传原始音频；key 进 OS 凭据库；日志默认本地 7 天滚动、脱敏；遵守 PIPL/GDPR；发布隐私政策、数据处理清单与子处理者名单。
- 【建议】安全：LLM 输出只作文本/TTS，不直接执行工具；未来开放工具必须“确认后执行+白名单+可撤销”，防提示注入；网页/剪贴板内容不可信；AI 内容按平台要求标识；云端返回做 HTML 转义。

## 5. 性能目标（原 §5；建议验收目标，非实测）

参考机：i5-8250U/8GB/1080p、i5-12400/16GB/2K、4K@150%。

| 维度 | 建议目标（未实测） |
|---|---|
| 安装包/安装后 | ≤12MB（WebView2 bootstrapper 模式，不含 AI/语音包）/ ≤35MB；首角色包 ≤3MB |
| 启动/显隐 | 冷启动首帧 ≤2.5s（SSD 热缓存）；温启动 ≤1.5s；托盘恢复 ≤200ms；隐藏恢复不重建 WebView |
| 休眠/静态待机 | 10 分钟平均 CPU ≤0.5%（单核百分比）；无持续 rAF/GPU 提交；整机功耗增量目标 ≤1.5W；GPU 引擎利用率接近 0 |
| 仅注视/呼吸 | 限 30fps；CPU ≤2%（单核）；掉帧 <2% |
| 拖拽/抛掷 | 60fps；主线程 frame p95 ≤8ms；长任务 >50ms 为 0；p99 ≤16.7ms |
| 内存 | 应用+WebView2 子进程总工作集 idle ≤180MB；比空白 Tauri 增量 ≤80MB；8h 浸泡增长 ≤20MB |
| 资源 | 单角色 `.riv`/贴图合计 ≤2–3MB；贴图边长 ≤2048（超 2K 需分片）；启动资源 ≤4MB |
| 可靠性/更新 | 无崩溃会话 ≥99.5%；更新成功 ≥99%；失败可回滚；Rive 失败自动回退 SVG |
| 隐私/网络 | 冷启动除更新检查（可关）无网络；AI/麦克风/天气默认关 |

## 6. 性能工程、更新与签名（原 §5）

- 【建议】降耗：单一 rAF 调度器、状态机驱动；隐藏/最小化/全屏/锁屏/用户点“休息”→ `pause()` + 停 rAF/物理/轮询/定时器；Rive `enableSettling:true`；`deferDecoding`；缓存 `.riv`；`prefers-reduced-motion` 切静态图或 5–10fps。
- 【建议】渲染：优先 transform/opacity，避免 SVG 滤镜、CSS drop-shadow、backdrop-filter、大面积 blur/shadow；DPR ≤2（低端 1.5）；离屏预渲染影子；单 canvas；清理不用的纹理/监听；不每帧改 React state；低频 UI 与 60fps 动画隔离。
- 【建议】自适应：按 EWMA 帧时间 + 掉帧率 + 电源状态降级（60→30fps、关物理/粒子、降 DPR、关 Rive 高级混合）；在 4K/150% 与 Intel UHD 上必测；WebView2 的 GPU/合成器有基线占用，必须测“增量”。
- 【建议】打包：release `lto=true`、`opt-level="s"/"z"`、`codegen-units=1`、`panic="abort"`、`strip=true`；capability 最小权限、不装不用插件；CJK 字体子集或系统字体；Lottie/Pixi/Three 动态 import；WebView2 默认 `downloadBootstrapper`，企业离线另给 offlineInstaller。
- 【事实】Tauri 更新器用签名更新清单：私钥由 CI 持有，公钥写入 `plugins.updater.pubkey`，`bundle.createUpdaterArtifacts=true`。【建议】HTTPS + 公钥钉死；签名校验失败拒绝安装；灰度 1%→10%→50%→100%；保留上一版本安装包与回滚开关；更新前保存计时与窗口状态；下载完成后再提示重启；不在拖拽/对话中途打断。【推断】当前 updater 默认整包下载（无内置差分包），压小主包比做差分更实际。
- 【建议】崩溃恢复：SQLite `WAL` + 短事务；关键状态（计时截止、当前动作、窗口位置）每 5–10s 与 `WM_QUERYENDSESSION`/隐藏前落盘；配置原子写；版本化 schema + 迁移回滚；本地 panic hook + 脱敏崩溃日志；`RegisterApplicationRestart` 需用户同意；单实例；更新失败保留旧版；启动自检（WebView2/GPU/Rive 加载）失败自动降级/安全模式。
- 【建议】无障碍：跟随 `prefers-reduced-motion`；提供减少动态/关动画/关置顶/静音；键盘可达的托盘菜单、全局快捷键、设置/对话全键盘；焦点可见；Canvas 角色 `aria-label`/状态文本 + 隐藏 HTML 状态面板供读屏；语音输出配字幕/文字气泡；`forced-colors`；不用颜色单独表意；自动语音默认关。
- 【建议】i18n：`zh-CN`/`en` 起步，JSON 资源 + `Intl`，不拼句子；TTS 按 locale 选音色；日期/时区/复数/数字；CJK 字体子集；RTL 预留。
- 【建议】日志/错误上报：默认本地滚动日志（7 天/≤10MB，脱敏），一键导出；崩溃/性能上报必须 opt-in，发送前展示字段，匿名安装 ID 可重置，采样、可关；不采集对话/语音/输入。
- 【建议】发布安全：Capability 最小权限；启用 CSP 时为 WASM 加 `script-src 'wasm-unsafe-eval'`；禁远程脚本/CDN；不用 `dangerousDisableAssetCspModification`；公开安全联系与漏洞处理流程；依赖锁定 + Dependabot/Renovate + `cargo audit`；SBOM 与第三方许可清单随安装包分发。

## 7. 推荐路线图（原 §6）

> 以下为原报告建议时点；与本项目当前 Wave 1（纯逻辑、W1 零新依赖）/W2（接线、实测、原创替换）的映射见 §8。

| 阶段 | 重点 |
|---|---|
| 现在（0–4 周） | 性能基准与 SLO 仪表；生命周期改造（hidden/fullscreen/lock/托盘→停 rAF、Rive pause+settling、停轮询、reduced-motion）；Verlet 头发/尾巴 + 抛掷/睡眠/边缘 clamp + 单次 IPC；点击穿透命中区 + DPI/多屏 work_area + 透明白闪修复；SAPI TTS→WebAudio 口型；更新签名+灰度+回滚+状态持久化+脱敏日志；无障碍基线；抽 `CharacterRenderer`，Rive 依赖进包但默认关。 |
| 3 个月内 | Rive 主角试点：1 个角色、12–20 个状态、gaze/mouth/拖拽/落地，与 SVG 版 A/B；云对话 opt-in（流式/取消/超时/重试/熔断/配额/降级）；语音（系统 ASR 或 whisper.cpp 按住说话）；角色生产管线；崩溃/性能上报 opt-in；i18n en；无障碍与高对比度审计。 |
| 长期（3–12 个月） | 角色包平台（自有 Rive 包 + 校验/签名/审核；用户导入仅安全资产；Live2D 商店先过 Expandable 审批与法务）；3D 高级皮肤（Three.js/PixiJS 3D，按需下载）；本地小模型人格/情绪/习惯与长期记忆；多端/商店规模化与实验平台。 |

- 【建议】若只能做三件：① 空闲/隐藏降耗 + 点击穿透/DPI/全屏生命周期；② Verlet 二级运动 + 抛掷落地手感；③ Rive 主角试点（决定是否升级渲染栈）。

## 8. 对小番茄的决策含义（≤5 条，映射阶段/任务）

1. **W1 不换渲染栈：纸偶继续默认，Rive 先做接口与试点准备。** W1-05 按需渲染调度、W1-02 三态、W1-04 环境反应先形成可测契约；W2 做 Rive 试点与性能基准（12–20 状态、透明窗口/150% DPI/多屏/RDP/8GB 参考机 A/B，未达标就继续纸偶）；长期才有 3D 皮肤。明确不做：W1 引入 Rive 依赖或 3D；未实测就宣称性能达成。
2. **许可先于表现力：Rive 运行时 MIT 但编辑器专有，Live2D/Spine 不默认引入。** W1-06 角色包格式 v1 只做 manifest 校验/许可声明，不执行脚本、不导入 Live2D 模型；W2 由负责人决定 1–2 个 Cadet 席位预算与 PoC，并做法务复核。明确不做：把 Rive 宣传为“全开源”、打包 Live2D 示例模型、内置付费运行时。
3. **原创生产管线是 W2 瓶颈；AI 只辅助，源文件与授权链必须保留。** W1-06 接收原创/自带素材；W2 原创角色替换时采用 PSD/SVG→Rive 分层/命名/锚点规范、CI 校验与备份；长期产品化管线。明确不做：把 AI 图当唯一源、生成/使用未授权动漫角色或音色。
4. **物理/交互与性能是可测契约，不是口号。** W1-05 调度器 + W1-02/W1-04 的场景优先级；W2 基线/SLO、点击穿透/DPI/多屏/全屏生命周期、Verlet 与抛掷手感；性能目标先测后宣称。明确不做：低端机无降级、以任务管理器单进程代替增量测量。
5. **AI/语音分层后置、默认关；更新签名是 W2 分发前提。** W1 不动 AI；W2 做签名更新/灰度/回滚与（可选）云对话 opt-in；长期才评估本地小模型与语音包。明确不做：默认联网/麦克风/摄像头、前端共享 API key、通用 AI 聊天作为首发卖点。

## 9. 来源 URL（原报告所引）

- Rive：[Runtime Sizes](https://rive.app/docs/runtimes/runtime-sizes.md)、[Pricing](https://rive.app/docs/account-admin/pricing.md)、[Lottie Files](https://rive.app/docs/editor/assets/lottie.md)、[Canvas vs WebGL2](https://rive.app/docs/runtimes/web/canvas-vs-webgl.md)、[Best Practices](https://rive.app/docs/getting-started/best-practices.md)、[LICENSE](https://cdn.jsdelivr.net/gh/rive-app/rive-wasm@master/LICENSE)、[Rigging](https://rive.app/docs/editor/manipulating-shapes/manipulating-shapes.md)、[Bones](https://rive.app/docs/editor/manipulating-shapes/bones.md)、[State Machine](https://rive.app/docs/editor/state-machine/state-machine.md)、[Backup](https://rive.app/docs/editor/exporting/exporting-for-backup.md)、[Rive CLI](https://rive.app/docs/cli/overview.md)
- Lottie/Pixi/Three：[lottie-web@5.13.0](https://unpkg.com/lottie-web@5.13.0/package.json)、[dotLottie-web@0.85.0](https://unpkg.com/@lottiefiles/dotlottie-web@0.85.0/package.json)、[pixi.js@8.24.0](https://unpkg.com/pixi.js@8.24.0/package.json)、[three@0.188.0](https://unpkg.com/three@0.188.0/package.json)、[DragonBones LICENSE](https://cdn.jsdelivr.net/gh/DragonBones/DragonBonesJS@master/LICENSE)
- Spine/Live2D：[Spine Runtimes License](https://esotericsoftware.com/spine-runtimes-license)、[Spine Editor License](https://esotericsoftware.com/spine-editor-license)、[Live2D SDK Release License](https://www.live2d.com/en/sdk/license/)、[Proprietary License](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html)、[Open Software License](https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html)、[Auto Deformer](https://docs.live2d.com/en/cubism-editor-manual/auto-generation-of-deformer/)、[Auto Mesh](https://docs.live2d.com/en/cubism-editor-manual/mesh-edit/)
- Tauri/Windows：[WindowConfig](https://v2.tauri.app/reference/config/#windowconfig)、[Window API](https://docs.rs/tauri/latest/tauri/window/struct.Window.html)、[Monitor](https://docs.rs/tauri/latest/tauri/window/struct.Monitor.html)、[Updater](https://v2.tauri.app/plugin/updater/)、[CSP](https://v2.tauri.app/security/csp/)、[QUERY_USER_NOTIFICATION_STATE](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/ne-shellapi-query_user_notification_state)、[WTSRegisterSessionNotification](https://learn.microsoft.com/en-us/windows/win32/api/wtsapi32/nf-wtsapi32-wtsregistersessionnotification)、[RegisterApplicationRestart](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-registerapplicationrestart)
- AI/媒介：[llama.cpp](https://github.com/ggml-org/llama.cpp)、[whisper.cpp](https://github.com/ggml-org/whisper.cpp)、[Piper PyPI](https://pypi.org/project/piper-tts/)、[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)、[openWakeWord](https://github.com/dscripka/openWakeWord)、[ONNX Runtime](https://github.com/microsoft/onnxruntime)、[Qwen3](https://github.com/QwenLM/Qwen3)、[US Copyright Office AI](https://www.copyright.gov/ai/)、[Sozi](https://sozi.baierouge.fr/pages/10-about.html)、[Blender GPL](https://docs.blender.org/manual/en/latest/getting_started/about/license.html)
- 其他：[MDN AnalyserNode](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode)、[MDN Page Visibility](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)、[MDN prefers-reduced-motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion)、[SetWinEventHook](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwineventhook)

## 10. 证据边界与待验证（原 §7）

- **性能未实测**：未在目标机跑基准；§5 所有数字都是建议验收目标，不是现状。正式选型前需约 1 周 PoC：Rive 在透明窗口 + 150% DPI + 多屏 + 远程桌面的帧率/内存；SAPI 中文音色与音频流口型；`noRedirectionBitmap`/透明窗口在 Win10 22H2 与 Win11 23H2/24H2/25H2 的组合。
- **检索限制**：检索服务在本次会话不可用（HTTP 402），改用官方文档/许可原文与 npm 元数据直取；版本为调研日可得版本，可能已更新。
- **待验证**：PixiJS “Puppet”未找到官方条目；若为第三方/内部工具，需提供包名/仓库再评；Rive 独立开源 `.riv` 编辑器截至调研日未确认；Rive 低端机/透明窗口表现、SAPI 口型链路均需实测。
- **许可/法律不是法律意见**：许可摘要基于调研日官方文本（Rive/Spine/Live2D/Tauri/各库 LICENSE），许可会更新；发布前须复核并让法务确认，尤其 Live2D Expandable、Spine 发布者/第三方分发条款、Rive 服务条款与 AI 模型/素材授权。
- **推断性质**：选型判断、路线工作量与“若只能做三件”的优先顺序是原报告建议/推断，不是已证实最优；如无实测数据不得对外宣称达成任何性能目标。
