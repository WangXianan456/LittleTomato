# 小番茄开放角色包格式 v1（manifest）

日期：2026-12-25
状态：第一阶段工程初稿，v1
实现：`src/characterPack.ts`
测试：`tests/characterPack.test.mjs`

> 本文档定义社区原创角色包的 **manifest v1** 数据格式和纯校验规则。许可证白名单、
> 版权与原创声明是产品/合规初稿，**不是法律意见**；正式发布前需要法务复核。

## 1. 范围与非目标

v1 只定义并校验一个 JSON manifest：

- `CharacterPackManifest` 类型、版本化字段、常量、许可证/原创声明和数量/大小上限；
- `validateCharacterPack(value, options?)` 与 `parseCharacterPack(json, options?)` 两个
  纯函数入口和稳定的错误结构。

**不在 v1 范围内**（这些能力不得从本格式推导为已实现）：

- `.tomato` / `.zip` 容器的读写、解压、目录遍历、文件查找与安装/卸载；
- 真实文件哈希、文件大小、图片像素尺寸的计算或校验；
- 数字签名、运行时加载、角色脚本或可执行内容；
- UI、画廊上传、审核后台、举报/DMCA 流程、网络请求、Rust 命令。

后续做容器与导入器的任务必须**重新做安全评审**。v1 的校验器不读取文件系统、不访问
网络、不启用定时器、不读取时钟、不依赖新包，也不修改传入的值。它不能替代容器校验
或人工审核。

## 2. 最小合法 manifest

manifest 是一个 JSON 对象（不是数组或原始值），不接受注释、尾逗号和未知字段。
下面的最小例子可以通过 v1 校验：

```json
{
  "schemaVersion": 1,
  "id": "little-sprout",
  "name": "Little Sprout",
  "version": "1.0.0",
  "author": "Example Creator",
  "license": "CC-BY-4.0",
  "copyright": "Copyright 2026 Example Creator",
  "originality": "original",
  "aiAssisted": false,
  "thirdPartyAssets": [],
  "preview": "assets/sprout-idle.png",
  "assets": [
    {
      "path": "assets/sprout-idle.png",
      "role": "idle",
      "bytes": 2048,
      "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    }
  ]
}
```

`bytes` 和 `sha256` 在这里只是**声明值**。v1 不会打开 `assets/sprout-idle.png`，也不会
重新计算哈希。

## 3. 顶层字段

所有字段必填。未知字段一律拒绝（包括嵌套对象里的未知字段）；字段类型必须与下表
一致。文本长度按 JavaScript `string.length`（UTF-16 码元）计算。

| 字段 | 类型 | 约束与含义 |
| --- | --- | --- |
| `schemaVersion` | number | 必须是整数 `1`。缺失、非整数或不是 1 都以独立错误拒绝；这是第一个闸门，不通过时不再读取其它字段。 |
| `id` | string | 小写 slug：`^[a-z0-9]+(?:-[a-z0-9]+)*$`，长度 1–64；不能与调用方传入的 `options.reservedIds` 中的 id 完全相同（区分大小写）。 |
| `name` | string | 非空，去除首尾空白后仍非空；最多 80 个 UTF-16 码元；不得含控制字符或 `<`、`>`。 |
| `version` | string | 角色包自身版本，SemVer 2.0.0 语法（如 `1.0.0`、`2.3.4-beta.1+build.5`），最多 64 个 UTF-16 码元。与 `schemaVersion` 无关。 |
| `author` | string | 非空，最多 80 个 UTF-16 码元；不得含控制字符或 `<`、`>`。 |
| `license` | string | 必须**精确等于**白名单之一：`CC0-1.0`、`CC-BY-4.0`、`CC-BY-SA-4.0`、`MIT`、`Apache-2.0`（区分大小写）。含义见第 7 节。 |
| `copyright` | string | 非空，最多 200 个 UTF-16 码元；不得含控制字符或 `<`、`>`。是作者提供的版权声明文本，不是所有权证明。 |
| `originality` | string | 必须明确为 `original` 或 `authorized` 之一；缺失或其它值都拒绝。含义见第 7 节。 |
| `aiAssisted` | boolean | 是否使用生成式 AI 辅助创作。必须是 JSON 布尔值；`true` 时的说明义务见第 7 节。 |
| `thirdPartyAssets` | array | 必填，可为空数组。最多 32 项；每项是对象，字段见第 4 节。 |
| `preview` | string | 预览图路径。路径语法必须与 `assets[].path` 相同，并且必须**精确等于**某个已声明 asset 的 `path`。 |
| `assets` | array | 必填，1–48 项（超过 48 项直接返回数量错误，不再逐项校验）；每项字段见第 5 节。至少有一项 `role` 为 `idle`；路径不得重复。 |

`id` 是否与内置角色冲突由调用方决定：校验器**不导入**角色清册，调用方必须通过
`options.reservedIds` 传入内置 id（例如 `characters.ts` 里所有角色 id）以及其它要保留
的名字。命中时返回 `RESERVED_ID`。

## 4. thirdPartyAssets 条目

每项恰好包含 `name`、`license`、`source` 三个字段，任意一个缺失都会被拒绝，额外
字段也会被拒绝。它不是 assets 列表的一部分，不参与 `preview` 引用，也不占 asset
数量/字节配额。

| 字段 | 约束 |
| --- | --- |
| `name` | 非空字符串，最多 100 个 UTF-16 码元；不得含控制字符或 `<`、`>`。 |
| `license` | 与顶层 `license` 相同的五项可再分发白名单，必须精确匹配。 |
| `source` | 非空字符串，最多 300 个 UTF-16 码元；不得含控制字符或 `<`、`>`。用来记录来源（作者页面、原始素材页、档案位置等）。 |

`source` 只是**来源说明文本**。它看起来像 URL 时（例如 `https://...`）也可以保存，
但校验器永远不请求它，后续导入器也不能把它当作下载地址。第三方素材必须逐项声明
来源和许可证；不能只写一个笼统的总声明。

## 5. assets 条目与角色枚举

每个 asset 恰好包含下列四个字段，缺一不可，额外字段会被拒绝。

| 字段 | 约束 |
| --- | --- |
| `path` | 以 `assets/` 开头的相对 POSIX 路径，最多 200 个 UTF-16 码元；只允许 `.png` 或 `.webp` 小写扩展名。详见第 6 节。 |
| `role` | 固定枚举之一（见下表）。 |
| `bytes` | 正的安全整数（`Number.isSafeInteger` 且 > 0），且不超过 `CHARACTER_PACK_MAX_ASSET_BYTES` = 1,500,000。 |
| `sha256` | 恰好 64 个**小写**十六进制字符（`^[0-9a-f]{64}$`）；由未来打包器/导入器计算并与真实文件比对。 |

`assets` 中至少有一个 `role: "idle"`。`preview` 必须引用已声明的 asset（可以不是
`idle`；建议用待机帧）并且路径不得重复。

v1 的角色枚举固定如下（不能自由扩展；扩展必须升格式版本）：

| role | 含义 |
| --- | --- |
| `idle` | 默认待机帧；每个包至少一张 |
| `blink` | 眨眼帧 |
| `happy` | 开心/互动回应 |
| `sleep` | 打盹或休息状态 |
| `walk` | 待机时的走动 |
| `drag` | 被用户拖动 |
| `focus` | 专注陪伴 |
| `break` | 休息互动 |
| `remind` | 提醒与到点提示 |

## 6. 路径与资源安全边界

v1 的路径规则是**词法层面**的保守白名单，不表示这些路径可以直接拿去操作文件：

- 必须以 `assets/` 开头，是相对于包根的 POSIX 路径，可以有子目录，例如
  `assets/koi/rest/sleep.webp`；
- 每一段必须以 ASCII 字母或数字开头，其后只允许 ASCII 字母、数字、`.`、`_`、`-`；
- 最后一段必须以 `.png` 或 `.webp` **小写**结尾；
- 最多 200 个 UTF-16 码元；
- 拒绝：空字符串、空段（`//`）、`.` / `..` 段（路径穿越）、开头 `/` 的绝对路径、
  盘符（`C:`）、反斜杠 `\`、URL/scheme（如 `https:`、`file:`）、`%`（百分号编码）、
  控制字符、`?` / `#`（查询或片段）、尾随 `/`、非 ASCII 字符；
- `path` 重复时在后面的条目上报 `DUPLICATE_ASSET_PATH`；
- `preview` 使用同一套路径规则，并且必须精确匹配某个 `assets[].path`，否则
  `PREVIEW_NOT_FOUND`。

资源数量/大小/摘要限制（都是导出的常量，校验器据此判断）：

| 常量 | 值 |
| --- | --- |
| `CHARACTER_PACK_MAX_ASSETS` | 48 |
| `CHARACTER_PACK_MAX_ASSET_BYTES` | 1,500,000（十进制 1.5 MB） |
| `CHARACTER_PACK_MAX_TOTAL_BYTES` | 3,000,000（十进制 3 MB） |
| `CHARACTER_PACK_MAX_THIRD_PARTY_ASSETS` | 32 |
| `CHARACTER_PACK_MAX_ID_LENGTH` | 64 |
| `CHARACTER_PACK_MAX_NAME_LENGTH` | 80 |
| `CHARACTER_PACK_MAX_VERSION_LENGTH` | 64 |
| `CHARACTER_PACK_MAX_AUTHOR_LENGTH` | 80 |
| `CHARACTER_PACK_MAX_COPYRIGHT_LENGTH` | 200 |
| `CHARACTER_PACK_MAX_THIRD_PARTY_NAME_LENGTH` | 100 |
| `CHARACTER_PACK_MAX_SOURCE_LENGTH` | 300 |
| `CHARACTER_PACK_MAX_PATH_LENGTH` | 200 |

`assets` 的 `bytes` 求和不得超过总上限；单个 `bytes` 不得超过单文件上限。
`assets` 超过 48 项时只报 `TOO_MANY_ASSETS`（不再逐项校验）。`thirdPartyAssets` 超过
32 项时只报 `TOO_MANY_THIRD_PARTY_ASSETS`。

**声明不是事实。** `bytes`、`sha256`、`preview` 只是 manifest 中的声明：

- v1 不读取真实文件，也不计算真实大小或 SHA-256；后续导入器必须实际计算并比对；
- v1 不检查图片解码后的像素尺寸，也不检查压缩包元数据；未来容器导入器必须另行
  防御 zip slip、符号链接/硬链接、重名与大小写碰撞、压缩炸弹、解压后总大小、
  非普通文件、目录穿越与超大像素等问题；
- v1 的 manifest 没有脚本字段，未知字段也一律拒绝，但“manifest 没有脚本字段”不等于
  未来的容器、解压器和加载器已经安全，它们必须重新评审；
- v1 只做结构与词法校验，不是恶意软件扫描、内容审核或法律审查。

## 7. 版权、许可与原创声明

### 7.1 许可证白名单

顶层 `license` 以及每个 `thirdPartyAssets[].license` 只接受以下五个值。空字符串、
`All Rights Reserved`、`UNLICENSED`、其它版本号（例如 `CC-BY-3.0`）、大小写变体或
任何未列出的值都返回 `INVALID_LICENSE`。这是一份**保守的、明确允许再分发的初稿**，
并非完整许可证列表：

| 值 | 简要含义（以许可证原文为准） |
| --- | --- |
| `CC0-1.0` | 以 CC0 弃权/进入公有领域，通常无需署名。 |
| `CC-BY-4.0` | 必须署名、提供许可证链接，并标明是否修改。 |
| `CC-BY-SA-4.0` | 署名并相同方式共享：改编作品需使用相同许可。 |
| `MIT` | 宽松许可，需保留版权与许可声明。 |
| `Apache-2.0` | 宽松许可，需附许可证、保留 NOTICE（如有）并标注修改，含专利条款。 |

上述是方便理解的摘要，不是法律意见；适用以许可证原文为准。白名单只表示素材的
**可再分发许可**，不自动授予商标、角色名称、肖像或第三方角色形象的许可，也不代表
小番茄项目为投稿人的权利背书。`copyright` 非空且不超长只是格式要求，作者声明不
能证明作品真的原创或已获授权。

### 7.2 originality（必须明确声明）

- `original`：投稿人声明该角色与资源为本人原创，没有复制、描摹或冒充现有受保护
  角色、IP 或特定画师的作品；
- `authorized`：投稿人声明已取得原权利人的明确许可，可以将该素材用于本包并按
  manifest 的 `license` 再分发，并保留可供后续审核的授权凭证。

`authorized` 并不意味着可以绕过许可证白名单；两种声明都必须同时给出允许的
`license` 和真实的第三方素材清单。校验器无法验证声明真伪。请勿投稿知名 IP、
同人角色、官方图片抠像或风格仿制品；项目**不提供**任何知名 IP 模板。

### 7.3 aiAssisted 与第三方素材

`aiAssisted` 是必填布尔值。`aiAssisted: true` 时，后续上传/投稿流程必须要求作者
说明使用的工具、生成日期以及人工修改（v1 manifest 只有这个布尔字段，不新增未知
字段来塞说明）。AI 辅助不会免除作者对原创/授权、许可证、第三方素材和真实性的
全部责任，也不意味着来源不明的素材可以投稿。

所有非作者原创的素材（纹理、笔刷、字体、音效等）都必须逐项写入
`thirdPartyAssets`，并给出名称、白名单许可证和可追溯来源。

### 7.4 校验器不能替代的事情

版权声明只是作者承诺，不能证明原创或授权；校验器不是法务审查。上传、画廊和分发
之前仍需（由后续 W2 等工作补齐并评审）：

- 人工审核/权利核验与抽样复核；
- 举报与 DMCA 下架通道、申诉与保留记录；
- 重复侵权处理与账号限制；
- 发布前由法务复核许可证白名单与声明文案。

## 8. 版本策略

- `schemaVersion` 是格式版本（当前只接受整数 `1`）；`version` 是角色包自己的
  SemVer 2.0.0 发布版本，二者互相独立。
- 未知或其它版本的 `schemaVersion` 返回 `UNSUPPORTED_SCHEMA_VERSION`，v1 校验器
  不会把它们当作 v1 来读。未来版本由导入器按 `schemaVersion` 分发，不做静默迁移。
- v1 **拒绝所有未知字段**（顶层、asset、thirdPartyAssets 条目都一样）。因此不能靠
  塞额外字段实现前向兼容；新增字段、改变必填性、改变枚举或许可证/大小规则都
  必须升 `schemaVersion`、更新文档并重新评审。
- 破坏性变更必须升版本；不要在不升版本的情况下收紧或放宽 v1 语义。

## 9. 校验 API、错误顺序与诊断

```ts
validateCharacterPack(value, options?): { ok: true; value } | { ok: false; errors }
parseCharacterPack(json, options?):        { ok: true; value } | { ok: false; errors }

type ValidationIssue = { path: string; code: string; message: string };
type options = { reservedIds?: readonly string[] };
```

- 成功返回 `{ ok: true, value }`（`value` 即传入的已通过校验的对象，不复制、不修改
  入参）；失败只返回 `{ ok: false, errors }`，**不返回部分 value**，也不抛异常。
- `parseCharacterPack` 只做 `JSON.parse` 加校验：非法 JSON 或不传字符串时返回一个
  `path: "$"` 的 `INVALID_JSON`，不抛异常。JSON 根不是对象时返回 `NOT_OBJECT`。
- `options.reservedIds` 是保留 id 数组，按字符串精确比较；它不属于 manifest 内容。
  校验器不导入内置角色表，调用方必须把内置 id 与要保留的名字传进来。
- `path` 语法是从根开始的点号/下标路径：`$` 是根，例如 `$.name`、
  `$.assets[0].path`、`$.thirdPartyAssets[1].license`。
- 错误 `message` 是**英文开发者诊断**，不是用户可见文案；W2 应按 `lines.ts` 登记
  用户可见的错误提示映射，不直接展示这些 message。

错误顺序是确定的（同样输入永远同样顺序）：

1. 根不是对象 → 唯一的 `NOT_OBJECT`；
2. `schemaVersion` 闸门失败 → 只返回这一个 `REQUIRED` / `INVALID_TYPE` /
   `UNSUPPORTED_SCHEMA_VERSION`，不再读取其它字段；
3. 顶层未知字段按 key 排序后报告；
4. 按第 3 节字段顺序逐个校验顶层字段；其中 `thirdPartyAssets`、`assets` 按数组下标
   递增，条目的未知字段先按 key 排序报告，然后按该条目的字段表顺序报告（`assets`
   内为 `path`、`role`、`bytes`、`sha256`；重复路径在 `path` 检查后报告）；
5. 全部字段检查之后做跨字段检查，顺序为 `preview` 是否存在、是否至少有一个
   `idle`、`assets` 声明字节总数是否超限。

主要错误码：`INVALID_JSON`、`NOT_OBJECT`、`REQUIRED`、`UNKNOWN_FIELD`、
`INVALID_TYPE`、`UNSUPPORTED_SCHEMA_VERSION`、`INVALID_ID`、`RESERVED_ID`、
`EMPTY_STRING`、`STRING_TOO_LONG`、`INVALID_TEXT`、`INVALID_VERSION`、
`INVALID_LICENSE`、`INVALID_ORIGINALITY`、`INVALID_PATH`、`INVALID_ROLE`、
`INVALID_BYTES`、`ASSET_TOO_LARGE`、`TOO_MANY_ASSETS`、
`TOO_MANY_THIRD_PARTY_ASSETS`、`INVALID_SHA256`、`DUPLICATE_ASSET_PATH`、
`PREVIEW_NOT_FOUND`、`IDLE_ASSET_REQUIRED`、`TOTAL_BYTES_EXCEEDED`。

## 10. 投稿者与后续实现清单

投稿者（以及未来打包器）提交前必须确认：

- [ ] `schemaVersion` 为 `1`，所有必填字段都存在，没有未知字段；
- [ ] `id` 是不与内置 id 冲突的小写 slug；`version` 是合法 SemVer；
- [ ] 明确的 `originality`、`aiAssisted`、`copyright` 与白名单 `license`；
- [ ] 所有第三方素材都在 `thirdPartyAssets` 中逐项列出名称、许可证、来源；
- [ ] `assets` 中路径都在 `assets/` 下且合法、无重复，至少有一个 `idle`；
- [ ] `preview` 指向真实声明的 asset；
- [ ] 声明的 `bytes`/`sha256` 真实可信（后续导入器将重新计算它们）。

后续 W2/容器导入器必须另行实现并评审：真实文件读取与大小/哈希比对、容器与解压
安全、图片解码限制、安装/卸载、UI、画廊上传、人工审核、举报/DMCA 与重复侵权
处理、以及法务复核。v1 校验通过只是进入这些后续检查的前提，不是安装或上架授权。
