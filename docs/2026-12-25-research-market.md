# 2026-12-25 调研浓缩：桌面宠物市场与差异化

> 仓库内决策证据｜数据截点：2026-12-25（Asia/Shanghai）｜范围：市场定位、竞品证据与样本限制、用户需求排序、差异化机会、IP/许可红线与建议。
> 标注：【事实】=原报告有来源的观察或抓取值；【推断】=原报告分析或产品假设；【待核实】=证据不足或未独立核实。数字为抓取时点值，非持续监测；来源 URL 见文末。
> 来源与核对：浓缩自原始 market 调研报告（仓库外临时材料，未入库），已逐条回对数字与限定词；文中的“原 §x”指原报告章节。许可/法律摘要不是法律意见，发布前须法务复核。

## 0. 结论先行（原 §0）

- 【事实】需求真实，但“桌宠+专注”不是空白：Bongo Cat（Steam）抓取时 179,932 人同时在线、历史峰值 222,488；开源 BongoCat 已内置番茄钟插件 `com.bongocat.pomodoro`，VPet 仓库已有 WorkTimer。
- 【推断】因此“有计时器”不能当壁垒。小番茄的定位假设：赢在“专注—休息—成长—不打扰”的完整体验，而不是功能更多，更不是“唯一”。
- 【事实】头部桌宠卖的是低门槛情绪价值：Bongo Cat 的“按键即反馈”、VPet 的免费+高互动+创意工坊、Desktop Mate 的授权 IP、Finch 的“照顾好自己，宠物也变好”。
- 【事实】高强度打扰会反噬：Clippy 被列入“最糟发明/软件失误”榜；Desktop Goose 以烦人为卖点；Desktop Mate 英文评测 61% 好评，VPet 95%、Bongo Cat 96%。【推断】“不打扰”必须是可验证的产品承诺。
- 【事实】AI 热度高但可持续性未证：AIRI 52,572★、Open-LLM-VTuber 15,428★，均自述早期或重构，靠捐赠/社区；部署、成本、隐私、长期记忆仍是门槛。【推断】AI 是需求信号，不是默认核心。
- 【事实】开源放大传播也放大侵权与盗版：MateEngine 作者自述对 182+ 项目提 DMCA（未经独立核实），部分盗版含恶意软件；代码开源不等于角色/动画/Live2D 模型授权。
- 【推断】窗口在收窄：QQ 宠物 2026-07-27 以 3D、AI 性格、手机 QQ 优先回归；BongoCat 向专注插件延伸。小番茄应以原创角色、可验证的不打扰、可恢复可审计的信任取胜（产品假设，待验证）。

## 1. 证据口径与样本限制（原 §0 方法）

- 【事实】方法：当日 web_search 因 API 402 不可用，改用 web_fetch 与公开 API：GitHub（ungh 镜像抓星标）、Steam 商店/SteamCharts、iTunes Search/RSS、Hacker News Algolia、项目 README/官网/百科。
- 【事实】口径：Steam 页面“English Reviews”是英文评测子集，“Recent Reviews”是近 30 天汇总，二者都不是全部历史评测；星标/复刻为 2026-12-25 的 ungh 镜像值。
- 【事实】样本限制：Steam 评论正文、GitHub Issues、Reddit 在本环境超时/反爬，未做全量词频；iTunes RSS 仅取到 Pou 最近 50 条、其中阅读 25 条。
- 【推断】“用户抱怨”和“需求排序”来自多源定性编码与证据强度，是方向性判断，不是统计显著结论。
- 【待核实】点名的 Neeko 未检索到可核验的独立桌面宠物项目；同名结果几乎全是《英雄联盟》英雄 Neeko。原报告不列为案例，并提示重名/IP 风险。

## 2. 竞品证据与关键数字（原 §1；均为抓取时值）

- 【事实】**VPet**（中国·开源+Steam·2023 至今）：GitHub 7,402★ / 719 forks；Steam 当前 5,702 在线、24h 峰值 7,013、历史峰值 85,283；近 30 天均值 4,483、上线首月均值 46,326；英文评测 3,782 条 95%，近 30 天 526 条 98%；3 个 DLC；Travel Pet $5.99（抓取时 15% off $5.09）；2023-08-13 免费上架；200+ 动画；已有 WorkTimer。
- 【事实】VPet 代码 Apache-2.0，但内置动画/图片版权归 VUP 制作组，另有非商用/商用/分发条件（商用需联系、不得售卖动画）。
- 【事实】**Bongo Cat（Steam 版，Irox Games，F2P）**：2025-03-05 上架；179,932 在线 / 24h 峰值 198,307 / 历史峰值 222,488；英文评测 32,987 条 96%；近 30 天 3,893 条 96%；24 种语言；按键→猫打任务栏的即时反馈。【待核实】内购/广告细节未披露。
- 【事实】**BongoCat（ayangweb，开源）**：25,335★ / 1,274 forks / 85 watchers；v2.4.1；2025-03-28 创建；Apache-2.0；README 称离线、不采集用户数据；内置 Pomodoro 插件 `com.bongocat.pomodoro` v1.0.0（要求 app ≥2.3.1）；含 Cubism Live2D 播放/渲染。
- 【事实】**Desktop Mate（infiniteloop）**：2025-01-07 上线；当前 3,284 在线 / 24h 峰值 4,288 / 历史峰值 23,388；近 30 天均值 3,340；英文评测 5,475 条 61%，近 30 天 142 条 75%；37,293 关注；179 项 DLC 内容；多款角色 DLC 中国区 ¥76（抓取时；部分 ¥38、折扣 ¥60.80）；官方授权动漫 IP。
- 【事实】**Desktop Goose**：2020-01-30 获 The Verge 报道；以烦人为玩法（抢鼠标/涂泥/不可控），只有 Esc、调低攻击性；【待核实】累计下载/收入无可靠公开数字。
- 【事实】**Shimeji-ee**：官网称需要 Java、仅 Windows；靠角色包与同人社区传播；Shijima-Qt 204★ 且已归档；【待核实】确切首发年、总下载/活跃用户无可靠统计；角色库大量流行文化 IP。
- 【事实】**Clippy**：1997（Office 97）登场、2007 下线、2021 以 Microsoft 365 emoji 回归；《史密森尼》2010 年将其列为“计算机史上最严重软件失误之一”，《时代》将其列入“50 项最糟糕发明”；【待核实】使用率/装机量无公开可信数字。
- 【事实】**QQ 宠物**：2005-06-06 上线，2018-09-15 停运，2026-07-27 回归（3D、AI 性格、手机 QQ 优先）；原版有免打扰/暂停成长；【待核实】官方未给可信峰值，不引用网传规模。
- 【事实】**Pou**（Zakeh）：2012-11-26 上线；2026-12-25 iOS 仍更新（v1.4.155）；美区 App Store 4.36★ / 3,930 个评分、$1.99；Android 免费；【待核实】Google Play 安装量未取得。
- 【事实】**Project AIRI**（moeru-ai）：52,572★ / 5,320 forks / 191 watchers；2024-12-01 创建；桌面 v0.16.2；README 自述“仍处于早期阶段”；自托管、Live2D/VRM、多 LLM/TTS/ASR；靠捐赠/赞助。
- 【事实】**Open-LLM-VTuber**：15,428★ / 1,907 forks；2023-11-24 创建，最后 push 2026-05-15；v1 只修 bug、v2 重写；长记忆暂时移除；本地优先、离线、Live2D 桌宠。
- 【事实】**MateEngine**：4,041★ / 362 forks；2025-03-20 创建；Unity + VRM、最多 9 角色；2026-12 源码停更；Steam 版约 $3–6；作者自述 2026 年对 182+ 项目提 DMCA、部分盗版含恶意软件（未经独立核实）。
- 【事实】**Finch（相邻标杆，非桌宠）**：2021-05-12 上线；美区 App Store 4.947★ / 788,325 个评分；核心 self-care 免费、Finch Plus 可选订阅。【推断】它验证“共生成就感”，小番茄应优先学它而非 Desktop Mate 的 IP 联名。

## 3. 用户真正在乎什么（原 §2；按出现频率，定性）

> 排序依据多源重复出现与证据强度，不是全量词频；Pou 评论与 HN 讨论偏移动/极客，Steam 正文未抓取；“高频/中高/中”是方向性判断。

1. **不被打扰的掌控感（高频）**：默认安静、可预期、随时能关。Clippy 不请自来、QQ 宠物专门设免打扰、Goose 需 Esc、Bongo Cat 的 HN 评论“productive Friday 没了”。
2. **轻量、稳定、不与游戏/会议冲突（高频）**：Pou 评论“一直崩溃/暂停后台视频”、Desktop Mate 61%、AIRI 自述早期 → 用户容忍少功能，不容忍卡/崩/冲突。
3. **角色是自我表达：换角色/做角色/改造（高频）**：VPet 创意工坊、BongoCat 自定义 Live2D、MateEngine 自定义 VRM、Shimeji 角色包 → 定制是桌宠的生命线。
4. **情感连接：共成长、被记得、被治愈（高频）**：Finch 788k+ 美区评分、Pou 评论“童年/怀念/可爱”、QQ 宠物怀旧回归、AIRI 52k 星 → “专注→番茄成长、休息→宠物回能”应替代纯计时数字。
5. **付费公平、无强广告、无“养不起”（高频）**：Pou 强制广告、Desktop Mate 179 项 DLC 且口碑 61%、QQ 宠物付费门槛；VPet/Bongo Cat 免费且 95–96% → 接受为角色/外观付费，反感被卡住。
6. **隐私、本地、数据归我（中高，AI 场景更高）**：BongoCat 离线/不采集、Open-LLM-VTuber 完全离线、AIRI 自托管 → 默认本地、AI 默认关，屏幕/麦克风须明示同意。
7. **开箱即用、稳定升级、数据可恢复（中高）**：Open-LLM-VTuber 配置/破坏性变更、Shimeji 要 Java、MateEngine 未签名被 Defender 误报、Pou 删后难找回 → 备份恢复应做到一键、可导出、跨版本迁移。
8. **桌面场景集成（中）**：开机自启、多屏、置顶/穿透、全屏、游戏兼容 → 不被卸载的底线，不是加分项。
9. **原创与安全可信：不是盗版、不是木马（中，但后果最重）**：MateEngine 182+ DMCA 自述、Shimeji 大量 IP 角色、Clippy 素材版权质疑 → 原创+签名+可审计就是转化率。

## 4. 差异化机会（原 §3）

> 难度 1–5；指标为待验证假设目标，不是承诺或实测。先注意：专注计时已非空白——BongoCat 官方 Pomodoro、VPet WorkTimer。

- **P0（0–3 个月）**
  - **1. 专注共生成长**：专注让番茄/小院生长，休息回能并解锁表情/物件。价值：把计时变成可见关系。风险：内疚/惩罚、过度游戏化。假设目标：D7 留存 +5pp、人均完成专注段 +20%、“内疚/被催”负评 <3%。
  - **2. 三态无打扰**：静默专注 / 待机陪伴 / 休息互动；默认少说话、不抢焦点；一键静音/隐藏/退出。假设目标：被打扰投诉 <2%、全屏被打断 <0.1%、计时完成率 +10pp。
  - **3. 休息仪式**：20-20-20、呼吸、伸展、喝水，宠物陪做。风险：医疗宣称、内容重复；注明非医疗建议。假设目标：休息段完成率 ≥60%、20-20-20 执行 +15pp。
  - **4. 开源信任基建**：签名安装包、SBOM、资产许可清单、隐私白皮书、DMCA/举报流程。假设目标：100% 发布包签名、关键资产许可覆盖 100%、高危漏洞 <72h 修复。
- **P1（3–9 个月）**
  - **5. 多宠小院**：先本地，后可选好友串门；风险 CPU、社交安全、未成年人。假设目标：2+ 宠用户 ≥15%、CPU 增量 ≤10%。
  - **6. 桌面环境感知**：全屏游戏/会议/共享/系统勿扰，自动静默，手动兜底；风险误判、反作弊、隐私。假设目标：全屏被打断 <0.1%、误静默 <2%、手动覆盖 <5%。
  - **7. 专注天气/节律周报**：本地、可关、可导出；风险隐私、健康宣称、报告疲劳。假设目标：周报打开率 ≥40%、分享率 ≥5%。
  - **8. 番茄工坊（UGC）**：角色/动作/台词/休息仪式的可视化创作；风险 IP/NSFW/恶意插件/审核成本、Live2D 可扩展许可。假设目标：创作者占 MAU ≥2%、UGC 安装占新增 ≥20%。
  - **9. 情绪减压互动**：把抛掷做成解压仪式（扔番茄/接住/烦恼投递）；风险“虐待宠物”观感、眩晕。假设目标：互动前后自评压力 −20%、NPS +。
- **P2（9 个月以后/实验）**
  - **10. 可选本地 AI 陪伴**：记住习惯，在合适时给一句休息建议；不做通用聊天，默认关、可删记忆。假设目标：30 天 opt-in ≥15%、推理成本/DAU <¥0.5、AI 用户 D30 +5pp。
- **先别做**：AI 闲聊、排行榜/强社交、大而全 UGC 市场——在核心“专注—休息”被验证之前，它们会把团队拖进成本、审核与合规。

## 5. 合规红线：IP、平台与许可（原 §4）

> 产品/市场研究，不构成法律意见；上线前请知识产权律师审阅合同、许可与下架流程。

- 【事实】GitHub 下架机制：DMCA 通知若指控整个仓库/包侵权，GitHub 可直接禁用；部分内容通常约 1 个工作日整改；可提交反通知；重复侵权可致账号被禁。商标投诉也可能暂停账号 → 下架可能波及整个仓库/品牌。
- 【事实】平台与商店不是避风港：MateEngine 作者自述 2026-12 对 Microsoft Store、Steam、Epic 及第三方 182+ 项目提 DMCA；有未授权版本靠周订阅赚“数千美元”；部分盗版含恶意软件，原作者被误指为病毒源；作者停止 GitHub 源码更新、新版只在 Steam $3–6（作者自述，未独立核实）。
- 【事实】“开源代码”≠“素材授权”：VPet 代码 Apache-2.0，但内置动画/图片归 VUP 制作组另行授权、商用需联系且不得售卖动画；Open-LLM-VTuber 的 Live2D 示例模型受 Live2D 单独许可、不在 MIT 内，中大型企业商用可能需额外许可；MateEngine 默认角色 All Rights Reserved、禁止随构建再分发；初音未来 VRM 需看 Booth 条款。
- 【事实】“署名”不等于“授权”：Bongo Cat 原画 @StrayRogue、配乐 @DitzyFlama，Steam 商业版授权关系未披露；Shimeji 角色库大量“popular culture”同人角色；QQ 宠物、Clippy 属腾讯/微软；Neeko 是 Riot《英雄联盟》英雄——名称、形象、音效、表情/截图均不可直接用。
- 【事实】Live2D 额外门槛：Cubism SDK 发布内容需 SDK Release License；个人/小规模豁免，但可扩展应用（如工坊/插件平台）可能被归为 Expandable Applications，需单独审批（协议至少提前 1 个月）。【推断】做 UGC/Live2D 工坊须把许可与审批周期算进路线图；纯原创精灵动画可先避开。
- 【事实+推断】名称也是 IP：`小番茄 / Little Tomato` 应在第 9 类（软件）、第 41 类（娱乐/教育）等做商标检索与域名/社媒核查；没有书面授权不要用“官方/联名/正版”。
- 【建议】原创替代：委托原创主形象/表情/动作，合同写清著作权转让/独占许可、署名、衍生/周边/商用/全球范围，保留 PSD/Live2D/Spine 源与创作过程，做版权登记与商标注册，建角色圣经（比例/色板/性格/口头禅/禁用场景）。
- 【建议】三层许可：代码（如 Apache-2.0/MIT）+ 原创美术/音频（单独许可或保留权利）+ 品牌商标（保留）；每个资产有来源/作者/许可证/授权范围清单；贡献者签 CLA；第三方字体/音效/音乐/模型逐个核许可。
- 【建议】商业化：免费核心 + 原创角色/皮肤/支持者包 + 先签约后上线的联名；可学 VPet“免费+DLC”、Finch“免费+订阅”，不用广告/强制卡点，不出售用户数据或“陪伴时长”。
- 【建议】UGC 边界：只做“用户自带/原创”工坊；上传前强制版权声明与许可选择；人工审核 + 举报 + DMCA agent + 重复侵权封禁；默认不提供知名角色模板/下载器；若集成 Live2D 做可扩展工坊，先满足 Expandable Application 审批。
- 【建议】安全与信任：代码签名、可复现构建/SBOM、自动更新、漏洞响应、隐私白皮书；MateEngine 的误报/克隆带毒教训说明：签名和安全是用户敢下载的理由。

## 6. 给小番茄的决策含义（≤5 条，映射阶段/任务）

1. **定位是“为专注与休息设计、且不打扰的原创桌宠”，不是“功能更多的桌宠”。** W1-01 成长内核 / W1-02 三态 / W1-03 休息仪式 / W1-04 环境反应先落逻辑；W2 做可见闭环与指标实测；W1-08 只沉淀证据。明确不做：以 AI 闲聊、排行榜或连续签到为主线。
2. **原创 IP 与许可链优先于增长；UGC 等法务就绪后再开。** W1-06 角色包格式只做许可声明/校验（不执行脚本）；W2 替换 10 个 IP、做 3–5 个原创、合同/版权登记/商标检索；长期才做工坊。明确不做：打包 Clippy/QQ 宠物/Neeko/Bongo Cat/动漫角色或 Live2D 示例模型；发布前完成 IP 尽调与清零。
3. **“轻、稳、可恢复、可验证”是信任卖点。** W1-05 按需渲染调度；W2 建性能基准与 SLO、签名安装包、自动更新/备份恢复实测；长期把 SBOM/隐私白皮书做成常态。明确不做：未实证就宣称性能目标或“完全安全”。
4. **增长用“15 秒可传播瞬间 + 开源/创意工坊 + Steam/国内双阵地”，商业用“免费核心 + 原创付费包”。** W2 做分发与原创角色；长期做工坊生态。明确不做：广告、卖陪伴时长/用户数据；不以 GitHub 星标当成功指标；先做 4–6 周封闭测试验证 D7、专注完成率、NPS、卸载原因。
5. **AI 放 P2、默认关。** W2 先做无 AI 的专注闭环；长期才评估可选本地 AI 陪伴（默认关、可删记忆）。明确不做：AI 闲聊/通用聊天、默认屏幕/摄像头识别、未授权音色/模型，不把 AI 当发布卖点。

## 7. 来源 URL（原报告所引，抓取于 2026-12-25）

- SteamCharts：[Bongo Cat](https://steamcharts.com/app/3419430)、[VPet](https://steamcharts.com/app/1920960)、[Desktop Mate](https://steamcharts.com/app/3301060)
- Steam 商店：[Bongo Cat](https://store.steampowered.com/app/3419430/Bongo_Cat/)、[VPet](https://store.steampowered.com/app/1920960/VPetSimulator/)、[Desktop Mate](https://store.steampowered.com/app/3301060/Desktop_Mate/)、[Desktop Mate DLC](https://store.steampowered.com/dlc/3301060/Desktop_Mate/)
- GitHub：[VPet](https://github.com/LorisYounger/VPet)、[VPet README](https://github.com/LorisYounger/VPet/blob/main/README.md)、[BongoCat](https://github.com/ayangweb/BongoCat)、[Pomodoro 插件](https://github.com/ayangweb/BongoCat/blob/master/plugins/pomodoro/plugin.json)、[MateEngine](https://github.com/shinyflvre/Mate-Engine)、[AIRI](https://github.com/moeru-ai/airi)、[Open-LLM-VTuber](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber/blob/main/README.md)、[Shijima-Qt](https://github.com/pixelomer/Shijima-Qt)
- 星标镜像（ungh）：[VPet](https://ungh.cc/repos/LorisYounger/VPet)、[BongoCat](https://ungh.cc/repos/ayangweb/BongoCat)、[AIRI](https://ungh.cc/repos/moeru-ai/airi)、[Open-LLM-VTuber](https://ungh.cc/repos/Open-LLM-VTuber/Open-LLM-VTuber)
- 官方/商店：[Finch 官网](https://finchcare.com/about-finch)、[Finch iTunes](https://itunes.apple.com/lookup?id=1528595748&country=us)、[Pou](https://www.pou.me/)、[Pou 评论 RSS](https://itunes.apple.com/us/rss/customerreviews/id=575154654/sortBy=mostRecent/json)、[Pou iTunes](https://itunes.apple.com/lookup?id=575154654&country=us)、[bongo.cat](https://bongo.cat/)、[Bongo Cat 历史](https://bongocat.pet/history)
- 社区/媒体：[Desktop Goose · The Verge](https://www.theverge.com/2020/1/30/21115103/untitled-goose-game-desktop-app-windows-memes-gifs)、[Clippy 报道](https://news.qq.com/rain/a/20210818A070Q000)、[QQ 宠物百科](https://wapbaike.baidu.com/item/QQ%E5%AE%A0%E7%89%A9)、[Shimeji 官网](https://kilkakon.com/shimeji/)、[Shimeji 角色库](https://kilkakon.com/shimeji/characters.php)、[Neeko · Riot Universe](https://universe.leagueoflegends.com/en_US/champion/neeko/)
- 许可/合规：[VPet README](https://github.com/LorisYounger/VPet/blob/main/README.md)、[Live2D SDK License](https://www.live2d.com/en/sdk/license/)、[GitHub DMCA](https://docs.github.com/en/site-policy/content-removal-policies/dmca-takedown-policy)、[GitHub Trademark](https://docs.github.com/en/site-policy/content-removal-policies/github-trademark-policy)、[MateEngine README](https://github.com/shinyflvre/Mate-Engine)、[Open-LLM-VTuber README](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber/blob/main/README.md)
- HN 讨论：[2020](https://news.ycombinator.com/item?id=24866896)、[2026](https://news.ycombinator.com/item?id=50956647)、[Clippy 素材版权](https://news.ycombinator.com/item?id=4038194)

## 8. 证据边界与待核实

- **数据截点**：全部数字是 2026-12-25 抓取值，非实时值，Steam 在线/评测与星标会变动；旧闻（如 Desktop Goose）只证明当时报道，不代表今天。
- **样本限制**：见 §1。需求排序与抱怨是用户多源定性编码，不是统计显著；Steam 评论正文、GitHub Issues 等未抓取。
- **待核实清单**：Bongo Cat（Steam）内购/广告细节；Desktop Goose 下载/收入；Shimeji 首发年/下载/活跃；Clippy 使用率/装机量；QQ 宠物官方峰值；Pou Google Play 安装量；MateEngine 182+ DMCA 为作者自述、未经独立核实；Desktop Mate 的抱怨归因部分来自利益相关方 MateEngine，需独立复核。
- **推断性质**：定位、差异化排序、各项目标（D7 +5pp、被打扰投诉 <2%、全屏冲突 <0.1% 等）都是原报告待验证假设/建议目标，不是已实现或承诺；不把“唯一”等绝对化说法当结论。
- **未测性能**：本报告不含性能实测；所有性能阈值/指标目标未实测（实测口径见技术浓缩文档）。
- **法律**：许可/合规是调研日摘要，非法律意见；商标类别只是检索提示，不构成可注册结论；发布前须 IP 律师尽调。
