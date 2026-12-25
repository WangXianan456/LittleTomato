# 2026-12-25 调研浓缩：首次体验、无打扰、情感连接与开源增长

> 仓库内决策证据｜数据截点：2026-12-25｜目标（原报告）：让百万级用户愿意下载、长期留下并主动推荐。
> 范围：首次体验、无打扰、情感连接、开放格式、无障碍、开源增长、指标与建议。
> 标注：【事实】=原报告联网核实并附来源编号；【推断】=原报告分析/建议；【待核实】=原报告标注为“常识”（本次未核实原文）或证据不足，落地前请复核。来源编号 [S1]–[S17] 对应文末 URL 列表。
> 调研限制：web_search 不可用（上游余额不足），改直接抓官方文档；GitHub API 限流；raw.githubusercontent.com、Google、Wikipedia 不可达；星标取自 shields.io，为约数；Windows“应用通知 UX 指南”专页 404，改用 App SDK 概览与系统 API 文档。

## 0. 结论先行（原 §0 核心结论）

- 【事实】下载转化的最大摩擦不是功能，而是“信任”和“第一分钟”：未签名安装包每个新版本都从零累积信誉并弹 SmartScreen 警告 [S3]；以“开箱即见、即时回应”为卖点的 BongoCat 约 25k 星 [S12]。
- 【推断】留存的核心是“被需要而不被讨厌”：提醒强度可预期、可降级，并感知系统状态（全屏、勿扰、演示、锁屏）[S6][S7][S8]。
- 【推断】增长的核心是“可创作的开放格式 + 可信赖的分发渠道”：VPet 用创意工坊和 MOD 制作器支撑长尾内容 [S10][S11]；微软建议 Store 为主渠道、winget 清单作为补充 [S2]。
- 【推断】下文所有留存/完成率/opt-in 指标均为待验证假设，W1 只落逻辑、不产生线上数据。

## 1. 首次体验与上手（原 §1）

- 【事实】Tauri 在 Windows 提供 NSIS（-setup.exe）与 WiX MSI 两种安装包；WebView2 运行时可选联网引导程序/内嵌引导程序/离线安装包/固定版本/跳过，默认需联网下载 [S5]。
- 【事实】微软分发指南：Store（MSIX）免代码签名且自带更新；winget 清单可为任意打包形式增加 `winget install` 入口 [S2]。
- 【事实】同类首屏：BongoCat 强调对键盘/鼠标/手柄的毫秒级响应 [S13]；VPet 官网第一屏是“点点她的头，打个招呼吧”的可操作演示 [S10]。
- 【推断】第一分钟成功时刻：启动数秒内出现在可见处并打招呼；唯一主行动“开始一个 25 分钟专注”；完成首个番茄立刻庆祝（统计页出现第一条记录）；不设注册、不弹权限墙。
- 【推断】引导不超过 3 步且可跳过；每步只教一个手势（摸一摸、拖一拖、开始专注）；默认只有 1 个角色，首次成功后再引导换角色/导入。
- 【推断】便携版（zip，数据存程序目录）与安装版（NSIS，数据存 AppData）并行；便携版适合 U 盘/受限环境和“先试后装”。（原报告将 Scoop/Chocolatey/静默安装等项目标为【常识】）
- 【推断】开机自启不要首次启动就问：建议第 2–3 次启动且至少完成 3 个专注之后，由桌宠对话询问，并说明可在托盘关闭（Tauri 有官方 autostart 插件 [S4]）。
- 【推断】卸载时提供“保留我的数据/一并删除”；清理自启项、托盘图标、计划任务；不卸载可能被其他应用共用的 WebView2 运行时。
- 【推断/待核实】反面：Clippy 未经邀请频繁打断（原报告标【常识】）；首次启动连续弹出自启、通知、评分等请求；安装过程中才联网下载依赖会让离线环境失败 [S5]。

## 2. 无打扰的陪伴设计（原 §2）

- 【事实】Apple HIG：发送通知前须取得同意；同一件事不要重复通知，即使用户没响应；不要用通知命令用户到应用内完成任务；应用在前台时改用不打扰方式；通知里不要出现敏感信息 [S7]。
- 【事实】Apple HIG：四级打断强度 Passive / Active / Time Sensitive / Critical；Time Sensitive 只用于正在发生或一小时内发生的事；营销内容不得使用高打断级别；应用内必须提供通知设置 [S8]。
- 【事实】Windows：显示通知前调用 `SHQueryUserNotificationState`，仅在返回“接受通知”时显示；安静时段只发关键通知；全屏应用开始/退出时系统不会推送变更消息，需应用自行轮询；以管理员权限运行的应用无法发送应用通知 [S6][S9]。
- 【推断】强度三级：轻=仅桌宠动作/气泡（不打断）；中=桌面横幅+轻提示音；重=系统通知并重复直到处理，只用于“长休息”这类一小时内相关事件。默认取“中”，用户可随时降级。
- 【推断】频率上限：只在计时节点提醒；每个周期最多 1 次“该休息啦”；用户连续 2 次忽略同类提醒后自动降为“轻”，并在统计页说明，让行为可预期。
- 【推断】系统状态感知：全屏/演示/勿扰/锁屏自动隐藏并静默；安静时段内只累计，结束后汇总一句“刚才完成了 3 个专注”。
- 【推断】不做惩罚式提醒：跳过休息不加码催促；提供“稍后 5 分钟”按钮。

## 3. 情感连接与留存（原 §3）

- 【事实】VPet 以“养成”为主线：等级、心情/体力/饱腹等状态、照片图鉴、食物与活动收藏、73 种自动动画和 52 种互动 [S10]。
- 【事实】BongoCat 的情感连接来自即时回应：对键盘、鼠标、手柄输入作出反应 [S13]。
- 【推断】成长与进化：专注时长转化为番茄成长（发芽、开花、结果），休息让它恢复精神；只前进，不倒退。
- 【推断】性格与心情：按作息给不同台词（早晨/午后/深夜），但心情不会因为用户“没专注”而变差。
- 【推断】记忆与回应：记住“第 100 个番茄”“连续 7 天按时休息”等里程碑，在空档温和回应。
- 【推断】节日与天气：可选项，默认关闭联网天气；节日彩蛋只用系统时间判断。
- 【推断】惊喜时刻：低频、随机、非任务化的小动作（伸懒腰、打盹说梦话），避免变成“每日签到”。
- 【推断】收集与成就：角色/贴纸/场景；成就只记录“完成过”，不记录“连续”，避免断签焦虑；多实例或好友码属后期，优先级低于单人体验。
- 【推断】伦理边界：不用损失厌恶（枯萎、死亡、清除进度），不用红色角标制造焦虑，不设计无限刷的信息流；用“遗憾测试”自检：一周后回看是否后悔？定位应是“用完即走，走了更好”。

## 4. 开放格式、个性化与创作生态（原 §4）

- 【事实】VPet 免费开源并支持 Steam 创意工坊；MOD 分五类：食物与物品、工作与学习、动画与互动、功能插件、角色；官方有 MOD 制作器、B 站视频教程与插件示例仓库 [S10][S11]。
- 【事实】BongoCat 有模型库和画师定制展示页（平台不参与交易并附风险提示），有 QQ 群、Discord、赞助入口和安全策略 [S13]。**【待核实】许可口径冲突**：本报告记源码 AGPL-3.0、内置模型 MIT [S13]；market 报告记 Apache-2.0。两报告不一致，引用前以仓库 LICENSE 复核。
- 【事实】Shimeji 社区站收录约 1,450 个角色，以 ZIP 分发；“Shimeji-ee”与“原版日文 Shimeji XML”两种格式并存 [S14]。包结构为固定编号 PNG 序列帧 + actions.xml、behaviors.xml（原报告标【常识】）。
- 【推断】格式越简单（图片+文本），创作者越多；缺少版本号和校验会导致格式分裂（Shimeji 两套格式即例）。
- 【待核实】任意导入 Live2D 模型会触发 Live2D SDK 的授权条款（原报告标【常识，待核实】）。
- 【推断】版本化开放角色包（例 `.tomato` = zip）：manifest.json（schemaVersion、名称、作者、许可证、预览图）+ 图片或动画帧 + 按场景分组的多语言台词 + 可选行为参数（性格权重、自主动作频率）。
- 【推断】内置轻量编辑器：拖入图片预览动作、在表格填台词、一键导出包；“PNG 序列帧生成动画”模板。
- 【推断】分享：官网画廊 + GitHub Discussions 或专题仓库；包内强制许可证字段并明确内置素材的二次创作规则。
- 【推断】贡献指南：CONTRIBUTING（环境、目录结构、提交规范）、行为准则、`good first issue`、角色包制作教程，中英双语。

## 5. 无障碍与包容（原 §5）

- 【事实】WCAG 2.2：2.2.2（A 级）要求页面自动发起、与其他内容并行且超过 5 秒的动画可暂停、停止或隐藏；2.3.3（AAA 级）要求由交互触发的动画可关闭，除非是必要的 [S15]。
- 【事实】`prefers-reduced-motion` 已广泛支持；Windows 11 对应“设置 > 辅助功能 > 视觉效果 > 动画效果”，WebView2 页面可直接用该媒体查询响应 [S16]。
- 【推断】减少动画：跟随系统“减少动画”设置，自动关闭抛掷物理、弹跳和大位移，改为淡入淡出；应用内也提供开关。
- 【推断】读屏与键盘：提供可聚焦的托盘菜单和全局快捷键（开始/暂停/休息）；设置窗口使用带可读标签的原生控件语义。
- 【推断】色觉：状态不只靠红绿区分，辅以图标或文字；正文对比度不低于 4.5:1。
- 【推断】认知负荷：默认值可用、设置项分组、避免多层嵌套；提供“简洁模式”。
- 【推断/待核实】儿童与老年：不收集未成年人信息；提供大字号和更慢台词；默认关闭社交与联网功能（原报告引【常识】：个人信息保护法对不满 14 周岁未成年人有特别要求）。
- 【推断】国际化：文案全部外置；手势、颜色、动物含义因文化而异，角色与台词上线前由本地化人员审核；日期、时间和一周起始日按地区格式化。

## 6. 开源增长与分发（原 §6）

- 【事实】微软：多数开发者以 Store 为主渠道；Store 分发的应用由微软签名，不会出现 SmartScreen 警告；未签名文件每个新版本都从零累积信誉，已签名信誉可跨版本延续；新应用信誉通常需数周和数百次干净安装 [S2][S3]。
- 【事实】EV 证书已不能立即绕过 SmartScreen；Artifact Signing（原 Trusted Signing）起步 $9.99/月，支持个人身份验证，但要求付费 Azure 订阅；传统 OV 证书约 $150–300/年 [S1][S2][S3]。
- 【事实】Windows 11 的 Smart App Control 会拦截未知的未签名应用，用户只能整体关闭该功能 [S5]。
- 【事实】同类项目规模：BongoCat（据称基于 Tauri，未核实）约 25k 星 [S12]；VPet 约 7.4k 星 [S17]（星标来自 shields.io，约数）。
- 【推断】README 首屏：10–15 秒演示动图/视频、一句话定位、下载按钮、一行安装命令（winget/Scoop/Store）、中英双语。
- 【推断】Releases：每个版本附安装包、便携包、校验值和变更说明；用 GitHub Action 自动构建和签名。
- 【推断】文档站：快速开始、FAQ、角色包制作、隐私说明；用 GitHub Discussions 做论坛。
- 【推断】社区：国内 QQ 群 + B 站 + 小红书演示；海外 Discord + Reddit；维护 Roadmap 和 `good first issue`；赞助（GitHub Sponsors/爱发电）说明资金用途。
- 【推断】渠道矩阵：Store（MSIX）优先，其次是 winget 清单、Scoop（便携包）、Chocolatey（需审核）、官网直装；Tauri 的 Store 打包指南本次未抓取（https://v2.tauri.app/distribute/microsoft-store/）。
- 【推断/待核实】国内安全软件：未签名或低信誉程序容易被 360、电脑管家拦截，应主动提交白名单或误报申诉（原报告标【常识】）。

## 7. 衡量指标（原 §7）

- 【推断】原则：默认不收集；统计为匿名、可选、可随时关闭；不上传窗口标题、应用名、文件名等可识别内容。
- 【推断】北极星：每周“完成至少 5 个专注并按时休息”的用户数（活跃用户中的有效子集）。
- 【推断】漏斗：下载 → 首次启动 → 完成首个专注 → 开启自启 → 第 1/7/30 天回访 → 分享或导入角色包。
- 【推断】质量指标：无崩溃会话比例、启动耗时、空闲 CPU 与内存占用。反向指标：通知关闭率、自启关闭率、卸载率（由更新检查请求的衰减估算）。
- 【推断/待核实】获取方式：首次成功体验后再询问是否“帮助改进”；只上报随机安装 ID、版本号和事件计数；可自托管 PostHog/Umami 或隐私优先的 Aptabase（有 Tauri SDK）。留存代理：按日/周去重更新检查请求（注意 NAT、多设备、缓存误差）；本地统计页提供“导出使用周报”。
- 【推断/待核实】崩溃率：自托管 Sentry/GlitchTip，或本地保存转储由用户主动上传；目标无崩溃会话 ≥99.5%（Android vitals 把用户感知崩溃率 >1.09% 视为异常，可作参考线）。

## 8. 对小番茄的决策含义（≤5 条，映射阶段/任务）

1. **首分钟闭环优先：零配置、单默认角色、唯一动作“开始专注”，首个番茄即庆祝。** W1-07 引导状态机（≤3 步可跳过、询问延后）、W1-01 成长内核先落逻辑；W2 做引导 UI、首个专注庆祝与完成率/D1/D7 实测。明确不做：首次启动弹权限墙、注册、评分/自启请求。
2. **把“不打扰”做成可验证承诺：三档强度、默认中、可降级，感知全屏/勿扰/锁屏/演示。** W1-02 三态策略、W1-03 休息仪式、W1-04 环境与行为规则；W2 接系统状态并实测被打扰投诉 <2%、全屏打断 <0.1%。明确不做：惩罚式提醒、连续签到/断签、强制打扰。
3. **开放角色包格式先行，编辑器与工坊后置。** W1-06 版本化 `.tomato` 格式 v1 与许可校验；W2 发布格式/校验器/示例原创包与受邀创作者；长期才做轻量编辑器、画廊、审核/DMCA。明确不做：知名 IP 模板/下载器、无版权声明的 UGC、Live2D 模型导入（先过 Expandable 许可评估）。
4. **信任与分发是 W2 的增长杠杆：签名、Store MSIX、winget、便携包，国内安全软件白名单。** W1 不新增分发工作；W2 做签名更新/灰度/回滚与 Store/winget 渠道；长期做品牌与社区。明确不做：未签名发布、以 GitHub 星标为成功指标、广告或卖数据。
5. **隐私优先度量 + 无障碍基线：默认不采集，首次成功后再询问；指标先本地、opt-in 匿名。** W1 不产生线上遥测；W2 做无障碍与 i18n 基线（减少动画、键盘/读屏、对比度 4.5:1）与可选匿名度量；长期只做最小字段。明确不做：默认遥测、上传窗口标题/输入内容、以焦虑/连胜驱动留存。

## 9. 来源 URL（原报告 [S1]–[S17]）

- [S1] Artifact Signing FAQ：https://learn.microsoft.com/en-us/azure/artifact-signing/faq
- [S2] Choose a distribution path for your Windows app：https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/choose-distribution-path
- [S3] SmartScreen reputation for Windows app developers：https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
- [S4] Tauri Autostart 插件：https://v2.tauri.app/plugin/autostart/
- [S5] Tauri Windows Installer：https://v2.tauri.app/distribute/windows-installer/ ；Tauri Windows Code Signing：https://v2.tauri.app/distribute/sign/windows/
- [S6] SHQueryUserNotificationState：https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-shqueryusernotificationstate
- [S7] Apple HIG – Notifications：https://developer.apple.com/design/human-interface-guidelines/notifications
- [S8] Apple HIG – Managing notifications：https://developer.apple.com/design/human-interface-guidelines/managing-notifications
- [S9] App notifications overview（Windows App SDK）：https://learn.microsoft.com/en-us/windows/apps/develop/notifications/app-notifications/
- [S10] VPet 官网：https://vpet.exlb.net/
- [S11] VPet Wiki – 桌宠 MOD 制作器：https://wiki.exlb.net/vpet/modmaker
- [S12] BongoCat 星标数（shields.io）：https://img.shields.io/github/stars/ayangweb/BongoCat.json ；仓库：https://github.com/ayangweb/BongoCat
- [S13] BongoCat 官网（模型库、定制、社区）：https://bongocat.pet/en
- [S14] Shimejis.org 桌宠与安装指南：https://shimejis.org/zh/desktop-pet/
- [S15] W3C WCAG 2.2 – 2.3.3 Animation from Interactions：https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html
- [S16] MDN – prefers-reduced-motion：https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion
- [S17] VPet 星标数（shields.io）：https://img.shields.io/github/stars/LorisYounger/VPet.json

## 10. 证据边界与待核实

- **数据截点与波动**：星标为 2026-12-25 的 shields.io 约数；BongoCat “基于 Tauri”未核实；Store/签名价格与政策会变，发布前复核。
- **调研限制**：web_search 不可用（余额不足）、GitHub API 限流、部分站点不可达；Windows 通知 UX 专页 404；Tauri Store 打包指南未抓取。原报告标为【常识】的条目本文件一律按【待核实】处理，不作已核实事实。
- **样本与证据强度**：BongoCat 星标是平台聚合数不是用户规模；VPet 互动/动画数为官网口径；Apple HIG 是跨平台通则（不是 Windows 现状）；本报告的“建议”多为原报告推断，尚无小番茄实测。
- **性能未实测**：本文件未做性能实测。文中的“无崩溃会话 ≥99.5%”“Android vitals >1.09% 参考线”等只是原报告建议/外部参考，不是小番茄现状；启动、CPU、内存目标见技术浓缩文档且均未实测。
- **许可非法律意见**：Store 分发、Live2D SDK、素材/字体许可等摘要为调研日信息，不是法律意见；发布前须法务复核授权链。
- **待验证假设**：北极星指标、漏斗、留存/完成率/opt-in 目标均为假设，需要在 W2 用本地统计或匿名可选数据验证；W1 不产生线上数据。
