# 小番茄 / Little Tomato

一个温柔提醒你专注与休息的 Windows 桌面小宠物。

## 🍅 下载使用

[![下载最新版](https://img.shields.io/badge/下载-Windows_x64_便携版-c0392b)](https://github.com/WangXianan456/LittleTomato/releases/latest/download/LittleTomato-windows-x64-portable.zip) ／ 直达：[Releases · 最新版本](https://github.com/WangXianan456/LittleTomato/releases/latest)

1. 从 [Releases](https://github.com/WangXianan456/LittleTomato/releases/latest) 下载 `LittleTomato-windows-x64-portable.zip`；
2. 解压后运行 `小番茄/little-tomato.exe`（免安装；设置和计时记录保存在本机用户数据目录）；
3. 双击桌宠展开信息栏，底部"设置"里挑选伙伴、配置专注节奏。

系统要求：Windows 10（2004+）或 Windows 11 x64，需安装 Microsoft WebView2（大多数设备已预装）。若首次启动无反应，安装 [WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/) 即可。

此版本未进行代码签名，Windows 可能显示未知发布者提示。

> 使用提示：按住拖动可移动（可以贴边放置）；单击摸摸、右键打开互动；托盘图标可隐藏/退出。

## 当前状态

现在共有二十五位伙伴：十五位原创伙伴（小番茄、蜜桃桃、芽芽、云朵、奶油猫，以及新加入的小闪、兜兜、木木、星糖、奶糖、橡果、珊瑚、小筝、月牙、蜜蜜）和十位非官方 Q 版卡通角色（皮卡丘、哆啦 A 梦、龙猫、卡比、Hello Kitty、小新、海绵宝宝、玉桂狗、库洛米、维尼熊）。双击桌宠 → 设置 → 伙伴小屋，可按“全部 / 原创伙伴 / 卡通伙伴”筛选并保存。角色共用立体晃动、拖动和互动能力，日常仍默认只显示宠物。

新加入的十位原创伙伴使用 Seedream 5.5 生成的整张透明立绘，渲染时整体轻摆、伸缩和拖动，不减帧；见 [十位原创卡通伙伴替换方案](docs/2026-12-23-original-roster.md) 与 [伙伴接入记录](docs/2026-12-23-roster-integration.md)。

卡通伙伴分两类实现：龙猫依据官方剧照核验后独立重绘为全身 SVG，保留眼睛跟随、眨眼、挥手等绑定动画，见 [官方参考核验](docs/2026-09-10-character-references.md)；其余九位应用官方图片抠像素材（`src/assets/characters/`），并按"纸偶骨架"方式把手臂、脚、耳朵切成独立图层，身体缺口做修补，复用同一套挥手、伸懒腰、摸摸、拖起与眼睛跟随动画，见 [官方素材抠像与骨架记录](docs/2026-09-10-stock-character-art.md)。九位抠像素材本轮只做无损清晰化（透明边缘清理、超采样与锐化），原始文件备份在 `D:\Coding\References\LittleTomato\2026-12-23-art\ip-originals\`；来源与使用边界见同文档。

默认仅显示小宠物。双击桌宠展开对话气泡、计时卡与底栏；再次双击、点击“收起”或按 Esc 可隐藏这些信息。收起后继续计时，透明空白区域不会拦截鼠标。键盘聚焦宠物后可用 Enter/空格切换显示。

宠物的瞳孔会跟随桌面鼠标，身体轻微转向；按住拖动时会悬起并随移动摆动，松开后带初速抛出、撞到屏幕边缘或地面会反弹并逐渐停稳，位置自动保存。采用轻量 CSS 透视效果，减少动画模式下保持静态且不抛掷。空闲 5 分钟没有键盘或鼠标操作时，桌宠会闭上眼睛打个盹，任意输入后醒来（可在“设置 → 提醒”关闭）；全屏应用、游戏或演示期间会自动隐藏，离开后恢复且不抢焦点。

桌宠支持点击摸摸、右键或底部“互动”打开动作面板，可打招呼、伸懒腰；配有短语、表情、鼠标视线跟随及短暂特效。计时卡显示本轮进度，正在运行或暂停时点重置会先确认。设置页支持 Ctrl+S 保存。

专注或休息结束时，桌宠会在信息栏里显示这条提醒，并提供“开始下一阶段”“延后 5/10/15 分钟”“跳过”与“知道了”。桌宠收起或藏进托盘时改为发送 Windows 通知，内容与通知上的点击唤回和窗口里显示的是同一条提醒；点击通知会唤回桌宠并直接显示它。全屏应用、演示模式、锁屏或休眠期间不会打断你，只保留最新一条提醒，回到桌面后再投递。如果一直没处理，会按“设置 → 提醒”里的强度追加轻推（温柔 1 次 / 标准 2 次 / 严格 3 次，间隔各自有限），之后彻底安静，提醒仍留在界面上等你处理。同一轮完成不会重复记录，重启后未到期的延后仍然有效。“提醒”页还能打开提示音，以及设置在每天固定时段进入安静模式——安静时段里不弹窗、不发通知、不播音，结束后补投最新提醒，跨午夜也可用。详见 [提醒闭环记录](docs/2026-10-12-reminder-loop.md)、[提醒节奏记录](docs/2026-12-17-reminder-cadence.md) 与 [提醒策略设置](docs/2026-12-20-reminder-policy.md)。

现有十五位可切换原创伙伴：小番茄、蜜桃桃、芽芽、云朵、奶油猫，以及小闪、兜兜、木木、星糖、奶糖、橡果、珊瑚、小筝、月牙、蜜蜜。在“设置 → 伙伴小屋”选择角色并保存即可应用，各有独立造型和点击短语，保留现有专注记录。详见 [角色美化记录](docs/2026-09-09-characters.md) 与 [十位原创卡通伙伴替换方案](docs/2026-12-23-original-roster.md)。

项目正在进行首个技术原型，已经包含：

- Tauri 2 + React + TypeScript 桌面应用骨架
- 透明、无边框、始终置顶的桌宠窗口
- 可拖动的 CSS 动画占位角色与聊天气泡
- Rust 驱动的专注、短休息和定期长休息，时长及轮次可配置，阶段由用户手动开始
- 开始、暂停、继续、提前结束，退出后恢复确认
- 透明区域穿透探针、右下工作区定位、拖动吸附与位置恢复
- 系统托盘显示、隐藏、计时快捷操作、剩余时间与退出确认
- SQLite 编号迁移、迁移前一致备份、状态与完成记录事务写入

点击桌宠底部“设置”或托盘“设置…”可打开独立设置窗口，配置专注与休息时长、长休息间隔、桌宠大小、置顶、减少动画、主题及开机启动。设置保存在本地；修改计时计划不改变正在运行或暂停的阶段。支持取消、恢复推荐设置以及 Esc 关闭。

正式角色美术、性格系统与更细的声音/安静时段设置将在后续迭代中加入。设置实现与验证见 [设置面板记录](docs/2026-09-09-settings.md)。

窗口与计时基础见 [首轮记录](docs/2026-09-08-progress.md)，单实例、原生锁屏/睡眠暂停与托盘菜单更新见 [第二轮记录](docs/2026-09-09-progress.md)。桌面宠物的放置与唤回参考了成熟开源桌宠 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 的做法，对照记录见 [拆解与可吸收项](docs/2026-12-17-dsh-pet-study.md)。

当前仍为原型：提醒的三条投递路径已在本机实测，但界面手势驱动的端到端复跑、通知的实际显示确认，以及真实锁屏/硬件睡眠、全屏隐藏、多屏与高 DPI 实测尚未全部完成。多屏空洞感知的放置算法已实现并有单元测试，但本机只有一块显示器，**尚未在真实多屏错位布局上验收**。

## 开发环境

- Node.js 24+
- Rust stable（MSVC 工具链）
- Visual Studio Build Tools（Desktop development with C++）
- WebView2 Runtime

```powershell
. ./scripts/dev-env.ps1
npm install
npm run tauri dev
```

本机依赖实体位于 `D:\Coding\Packages\LittleTomato\node_modules`，仓库中的 `node_modules` 是目录联接，请保留此约束。

验证：`npm test`、`npm run check`、`npm run check:lines`、`npm run build`、`cargo test --manifest-path src-tauri/Cargo.toml`、`cargo fmt --check --manifest-path src-tauri/Cargo.toml` 和 `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`。原生构建前需加载 Visual Studio 开发环境。

关闭已有小番茄后，可运行 `./scripts/smoke-windows.ps1`。脚本启动独立测试实例，通过鼠标点击和向其窗口发送消息验证实际 DPI、鼠标穿透、单实例、暂停恢复及隐藏唤回；不会锁定或休眠 Windows，测试数据库、日志与截图保留在 D 盘独立目录。增加 `-ColdStartRounds 10` 可检查两个进程同时冷启动。100%/125%/150% 系统缩放及冷启动结果见 [Windows 验收记录](docs/2026-09-09-windows-validation.md)。

## 数据与隐私

设置实机回归：`./scripts/smoke-windows.ps1 -SettingsChecks`，覆盖打开、校验、保存、外观更新、关闭重开、重启持久化和恢复推荐设置。

用户数据仅保存在本机的应用数据目录中，不上传、不遥测。开发中的数据库结构目前包含设置、计时记录与宠物状态。每个本地日期首次写入数据前，会在数据目录的 `data/backups/` 自动创建一份 SQLite 一致备份，并附带记录版本、时间与 SHA-256 的 JSON 清单；只保留最近 7 份，清理不会触碰备份目录以外的文件。在“设置 → 数据”里可以手动导出备份到任意位置、恢复应用备份列表，也可以点击“从文件恢复…”选择任意位置的 `.sqlite3` 导出文件（同名 `.json` 清单需放在一起，两者可一起改名）。恢复前会重新校验清单与完整性、自动备份当前数据，失败时自动回滚，详见 [任意导出文件恢复](docs/2026-12-23-portable-restore.md)。“设置 → 统计”会按本机日历日展示今天/本周的专注与休息时长、完成轮数和最近 7 天的节奏，只统计已完成的时段，不做评分或连续打卡。

为了让便携版也能发送系统提醒，程序会在当前用户注册表登记一个通知身份（`HKCU\Software\Classes\AppUserModelId\LittleTomato.DesktopPet`，只含显示名与图标背景色）。除此之外不会写入其他系统位置。

开发机器可以设置 `LITTLE_TOMATO_RUNTIME_DIR`，将 SQLite 与 WebView2 运行数据重定向到指定磁盘；未设置时使用 Windows 标准应用数据目录。

## License

程序代码计划采用 MIT License。小番茄角色名称与美术资产保留版权。

卡通角色名称和角色形象权利属于各自权利人；程序代码许可证不授予这些角色的相关权利，开源或非商用不等于获得角色授权。龙猫为项目内非官方同人化重绘；皮卡丘、哆啦 A 梦、卡比、Hello Kitty、小新、海绵宝宝、玉桂狗、库洛米、维尼熊九位直接内嵌了各自官方图片的抠像素材（见 [官方素材抠像与骨架记录](docs/2026-09-10-stock-character-art.md)），本轮只对这些图层做了透明边缘清理、超采样与锐化。这些图片文件不属于 MIT 许可范围，仅限本机个人使用，请勿单独提取、再分发或商用；原始图层备份在 `D:\Coding\References\LittleTomato\2026-12-23-art\ip-originals\`。
