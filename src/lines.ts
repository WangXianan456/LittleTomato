/**
 * 桌宠会说的话集中在这里：结构化台词表 + 长度契约。
 *
 * 改文案只改这一处；`validateContent()` 和 `npm run check:lines` 会检查每条都在
 * 上限内、不含 HTML 标签与控制字符。参照 dsh-pet 的 `tool-detail/copy.ts`：
 * 台词是数据，不是散落在组件里的字符串。
 */
import { characters } from "./characters.ts";

/** 长句（气泡、提醒）的上限，按码点计数。 */
export const MAX_LINE_CHARS = 40;
/** 按钮、动作标签等短文案的上限。 */
export const MAX_SHORT_CHARS = 12;
/** 无障碍描述（屏幕阅读器长句）的上限；比气泡长，但同样不许无界增长。 */
export const MAX_ARIA_CHARS = 60;

export type InteractionKind = "pet" | "wave" | "stretch";

/** 每位角色的开场问候与陪伴短句。 */
export const characterLines: Record<string, { greeting: string; reply: string }> = {
  tomato: { greeting: "今天也一起慢慢来吧。", reply: "需要专注时，我会陪着你。" },
  peach: { greeting: "今天也留一点甜给自己。", reply: "慢慢来，努力会悄悄结果。" },
  sprout: { greeting: "一点点进步，也在生长。", reply: "休息一下，给自己浇点水。" },
  cloud: { greeting: "把烦恼放轻，我陪着你。", reply: "深呼吸，让思绪飘一会儿。" },
  cat: { greeting: "喵，今天坐在你身边。", reply: "你认真做事，我认真陪你。" },
  spark: { greeting: "小闪报到，今天也要发光。", reply: "一点小电，够你慢慢用。" },
  pocket: { greeting: "兜兜在，需要什么都翻得到。", reply: "别急，我陪你一件件来。" },
  moss: { greeting: "树荫底下，先歇一会儿。", reply: "慢慢来，森林不催你。" },
  star: { greeting: "星糖滚过来，甜一下。", reply: "一颗小星星，也算进步。" },
  mochi: { greeting: "奶糖把今天系软一点。", reply: "慢慢来，软软地也会抵达。" },
  acorn: { greeting: "橡果想到一个好点子！", reply: "先做完这一小步，再玩。" },
  coral: { greeting: "珊瑚来啦，冒个开心的泡。", reply: "换口气，再继续也不迟。" },
  kite: { greeting: "小筝起飞，轻一点就好。", reply: "乘风慢慢来，不用急着落地。" },
  moon: { greeting: "月牙今晚替你守着。", reply: "嘴上不说，我一直在。" },
  honey: { greeting: "蜜蜜闻到蜂蜜味就来啦。", reply: "甜一点，才有力气继续。" },
  pikachu: { greeting: "皮卡！今天也充满能量。", reply: "给你的努力充一点电！" },
  doraemon: { greeting: "今天的计划，一起完成吧。", reply: "一步一步来，总会有办法。" },
  totoro: { greeting: "听，风吹过树叶的声音。", reply: "在这里歇一会儿也很好。" },
  kirby: { greeting: "向今天的小目标出发！", reply: "认真休息，再一起冒险。" },
  hello_kitty: { greeting: "今天也要照顾好自己。", reply: "一点小小的快乐，送给你。" },
  shinchan: { greeting: "动感光波，哔哔哔！", reply: "认真玩，也要认真休息。" },
  spongebob: { greeting: "我准备好了！一起加油。", reply: "抓水母之前，先抓住专注。" },
  cinnamoroll: { greeting: "今天的风，软软的哦。", reply: "慢慢来，云朵会等你的。" },
  kuromi: { greeting: "哼，今天也由我陪着你。", reply: "嘴上不说，心里支持你。" },
  pooh: { greeting: "来一点蜂蜜一样的休息？", reply: "休息，就是心里的蜂蜜。" },
};

export const interactionLines: Record<string, Record<InteractionKind, string>> = {
  tomato: { pet: "收到你的摸摸，今天也元气满满！", wave: "嗨！很高兴又和你一起。", stretch: "伸伸小手，我们一起放松一下。" },
  peach: { pet: "软乎乎的心情，分你一半。", wave: "桃桃在这里，陪你慢慢来。", stretch: "松松肩膀，给自己一点甜。" },
  sprout: { pet: "被照顾到啦，又长大了一点。", wave: "芽芽报到，今天也一起生长。", stretch: "向上伸展，像一棵小树一样。" },
  cloud: { pet: "送你一团软软的好心情。", wave: "飘过来，和你打个招呼。", stretch: "呼——慢慢呼气，放松一下。" },
  cat: { pet: "呼噜呼噜，喜欢这样陪着你。", wave: "喵！你的小同桌来啦。", stretch: "伸个懒腰，再舒舒服服地坐好。" },
  spark: { pet: "悄悄充电中，别告诉别人。", wave: "小闪蹦出来跟你打招呼！", stretch: "抻抻腿，给今天松松绑。" },
  pocket: { pet: "摸摸收到，口袋装好啦。", wave: "兜兜在，今天需要什么？", stretch: "先伸个懒腰，再慢慢找。" },
  moss: { pet: "树桩借你靠一会儿。", wave: "风把问候吹过来啦。", stretch: "像树一样，慢慢长高。" },
  star: { pet: "软软羊毛，分你一团。", wave: "星糖滚过来打招呼啦。", stretch: "伸展开，像星星一样亮。" },
  mochi: { pet: "耳朵弯弯，喜欢你的摸摸。", wave: "奶糖轻轻碰了碰你的手。", stretch: "慢慢伸开，软软地放松。" },
  acorn: { pet: "嘿嘿，橡果帽被摸歪啦。", wave: "橡果带着鬼点子来啦！", stretch: "先拉伸，再想下一个点子。" },
  coral: { pet: "咕噜，开心的小泡泡冒出来。", wave: "珊瑚在海里向你挥手。", stretch: "轻轻摆一摆，像海草一样。" },
  kite: { pet: "耳朵收到信号，好开心。", wave: "小筝滑翔过来啦。", stretch: "张开滑翔膜，轻轻起飞。" },
  moon: { pet: "哼，摸摸也不是不行。", wave: "月牙来巡夜，顺便看看你。", stretch: "收收翅膀，活动一下肩膀。" },
  honey: { pet: "甜度加一，蹭蹭你。", wave: "蜜蜜闻着你的味道来啦。", stretch: "伸个懒腰，再找点甜的。" },
  pikachu: { pet: "皮卡皮卡！收到你的好心情。", wave: "皮卡！今天的能量已就位。", stretch: "放松一下，给自己充充电。" },
  doraemon: { pet: "这份温暖，收进口袋里啦。", wave: "我来啦，一起想想好办法。", stretch: "先活动活动，再继续努力。" },
  totoro: { pet: "软软的肚子，借你靠一会儿。", wave: "森林里的朋友向你问好。", stretch: "像大树一样，慢慢伸展开。" },
  kirby: { pet: "啵哟！快乐像星星一样冒出来。", wave: "啵哟！一起开始今天的冒险。", stretch: "伸伸小手，准备轻盈地出发。" },
  hello_kitty: { pet: "把这份温柔系成一个蝴蝶结。", wave: "你好呀，今天也一起加油。", stretch: "松松肩膀，给自己一个拥抱。" },
  shinchan: { pet: "嘿嘿，被摸得美滋滋的。", wave: "嘿！动感小孩前来报到。", stretch: "伸展一下，像动感超人一样。" },
  spongebob: { pet: "咯咯咯，痒痒的，别停呀。", wave: "我准备好了！一起开始吧。", stretch: "去水母田之前，先拉伸一下。" },
  cinnamoroll: { pet: "耳朵扇一扇，好运飞过来。", wave: "汪！小云朵飞来陪你了。", stretch: "张开耳朵，像云朵一样轻盈。" },
  kuromi: { pet: "哼，才、才没有很开心呢。", wave: "来啦，酷酷的伙伴登场。", stretch: "活动一下，计划才不会乱。" },
  pooh: { pet: "软软的，像刚刚好的蜂蜜。", wave: "你好呀，我是小熊维尼。", stretch: "伸个懒腰，想想蜂蜜罐。" },
};

export const reminderTemplates: Record<"focus" | "short_break" | "long_break", (name: string) => string> = {
  focus: name => `这一轮完成啦，和${name}一起休息一下吧！`,
  short_break: name => `短休息结束啦，和${name}回到专注吧！`,
  long_break: name => `长休息结束啦，和${name}继续专注吧！`,
};

/** 第二次及以后的提醒不再重复原句，改成一句更轻的“顺便提一句”。 */
export const followUpReminderTemplates: Record<"focus" | "short_break" | "long_break", (name: string) => string> = {
  focus: name => `刚才那一轮已经完成啦，和${name}歇一会儿吧。`,
  short_break: name => `已经歇了一会儿啦，准备好和${name}继续吧。`,
  long_break: name => `长休息够啦，和${name}慢慢回到专注吧。`,
};

/** 提醒面板的按钮标签。 */
export const reminderActionLines = {
  rest: "休息",
  focus: "专注",
  snooze: "延后",
  skipBreak: "跳过休息",
  dismiss: "知道了",
} as const;

/** 延后中的状态文案。 */
export const snoozeLines = {
  remaining: (minutes: number) => `还有 ${minutes} 分钟`,
  soon: "马上提醒你",
} as const;

export const recoveryLines = {
  locked: "锁屏前的进度已保存，继续吗？",
  sleep: "欢迎回来，休眠前的计时还在。",
  disconnected: "连接回来啦，要继续计时吗？",
  unresponsive: "刚才暂停了一下，准备好再继续。",
  default: "上次的计时还在，继续吗？",
} as const;

export const speechLines = {
  error: "暂时没能保存，请稍后重试。",
  storageIssue: "存档读不出来，先按新档案继续。",
  focusCompleted: "这一轮完成啦，休息一下吧！",
  restCompleted: "休息好啦，准备开始下一轮？",
  focusing: "我会安静陪你，专心做眼前的事。",
  resting: "放松肩膀，也让眼睛休息一会儿。",
  sleeping: "我先打个盹，你回来叫我。",
} as const;

/** 短休息仪式：标题、各步指引、动作标签与中性结果文案。 */
export const restRitualLines = {
  title: "小休息仪式",
  subtitle: "跟着做几步，随时可以跳过。",
  disclaimer: "这只是放松引导，不是医疗建议。",
  discomfort: "身体不适请停止，不用勉强。",
  stepDone: "这一步完成啦，慢慢来。",
  skippedStep: "跳过也没关系，按自己的节奏来。",
  completedTitle: "休息完成",
  completedMessage: "小休息完成啦，按自己的节奏继续。",
  endedTitle: "先休息到这里",
  endedMessage: "想再来的时候随时开始，不用勉强。",
  steps: {
    lookAway: { title: "20-20-20 远眺", guidance: "看向 6 米外的远处 20 秒，让目光放松。" },
    breathe: { title: "慢慢呼吸", guidance: "慢慢吸气，再缓缓呼气，跟着自己的节奏。" },
    stretch: { title: "轻轻伸展", guidance: "转转肩膀，伸伸胳膊，动作轻一点。" },
    water: { title: "喝点水", guidance: "喝几口水，慢慢咽下，给自己一点停顿。" },
  },
  actions: {
    start: "开始",
    skipStep: "跳过这一步",
    finishEarly: "提前结束",
    restart: "再来一次",
    done: "完成",
  },
} as const;

/** 首次体验引导：三步介绍的标题与说明、动作标签、各类询问。 */
export const onboardingUiLines = {
  title: "欢迎来到小番茄",
  subtitle: "三步就好，随时可以跳过。",
  progressLabel: "引导进度",
  stepOf: (index: number, total: number) => `第 ${index} 步，共 ${total} 步`,
  steps: {
    meet_pet: { title: "认识你的伙伴", body: "它就在桌面上，点一下试试。" },
    try_interaction: { title: "和它互动一下", body: "右键有摸摸和伸展可选。" },
    start_first_focus: { title: "开始第一轮专注", body: "点开始，它会安静陪着你。" },
  },
  actions: {
    next: "下一步",
    startFocus: "开始专注",
    skip: "先跳过",
    finish: "完成",
    accept: "好啊",
    decline: "先不要",
  },
  asks: {
    telemetry: "愿意分享匿名使用情况吗？",
    autostart: "要我开机时自动出现吗？",
    rating: "喜欢的话，去评个分？",
  },
  waiting: "这些以后再说也可以。",
  skipped: "跳过也没关系，之后随时能看。",
} as const;

/** 成长小院的阶段名、说明与精力文案。 */
export const growthUiLines = {
  title: "成长小院",
  subtitle: "专注让它长大，休息让它回能。",
  stages: {
    sprout: "刚冒芽",
    leaf: "长出新叶",
    flower: "开出小花",
    fruit: "结出小果",
  },
  stageNotes: {
    sprout: "完成第一轮专注就会长大。",
    leaf: "再多几次专注，花苞就出来了。",
    flower: "再坚持几轮，就能结果啦。",
    fruit: "已经结果啦，慢慢来就好。",
  },
  labels: {
    growth: "成长",
    energy: "精力",
  },
  energyLow: "精力有点低，先休息一下。",
  energyFull: "精力满格，可以开始啦。",
  empty: "还没有记录，先做一轮专注吧。",
} as const;

/** 环境与里程碑反应：按 `AmbientReactionId` 登记的短句。 */
export const ambientUiLines: Record<string, string> = {
  time_of_day_morning: "早上好，今天慢慢来。",
  time_of_day_noon: "中午啦，吃点东西吧。",
  time_of_day_evening: "傍晚了，记得歇口气。",
  time_of_day_late_night: "夜里了，早点休息哦。",
  milestone_focus_1: "第一轮专注，记住这一刻。",
  milestone_focus_10: "十轮专注，你一直在进步。",
  milestone_focus_50: "五十轮专注，真了不起。",
  milestone_focus_100: "一百轮专注，我们做到了。",
  milestone_break_1: "第一次好好休息，做得好。",
  milestone_break_10: "十次休息，身体也记得。",
  milestone_break_50: "五十次休息，辛苦了。",
  milestone_break_100: "一百次休息，稳稳的节奏。",
  idle_return: "好久不见，回来啦。",
};

/** 成长阶段升级与首个专注完成时的一次性庆祝文案。 */
export const celebrationUiLines = {
  stageUpBodies: {
    leaf: "长出新叶啦，你一直在长大。",
    flower: "开出小花啦，真替你开心。",
    fruit: "结出小果啦，记住这一刻。",
  },
  firstFocus: "第一轮专注完成，今天开始有记录啦。",
  close: "知道啦",
} as const;

/**
 * 桌宠窗口自身的界面文案：计时状态与按钮、页脚、互动面板、确认对话框、
 * 气泡拖动提示与无障碍标签。原先散落在 `App.tsx` 里的中文字面量全部登记在这里，
 * 组件只引用、不再自带文案；带角色名/次数/分钟数的用模板函数。
 */
export const petWindowLines = {
  /** 计时卡片左上角的状态词；没有快照时显示 `preparing`。 */
  timerStates: {
    running: "进行中",
    paused: "已暂停",
    completed: "已完成",
    ready: "准备好了",
    preparing: "正在准备",
  },
  /** 计时卡片主按钮的文案；动作 id 仍由 `primaryAction()` 决定。 */
  timerButtons: {
    // 开始/休息/专注 已有登记，直接复用，避免同一句文案出现两份。
    start: restRitualLines.actions.start,
    pause: "暂停",
    resume: "继续",
    rest: reminderActionLines.rest,
    focus: reminderActionLines.focus,
    preparing: "准备中",
  },
  /** 计时卡片的无障碍标签与图标按钮文案。 */
  timerCard: {
    aria: "计时器",
    progressAria: "本轮进度",
    skipAria: "跳过，回到专注",
    resetAria: "提前结束并重置",
  },
  /** 气泡上“拖我也可以移动小番茄”的提示。 */
  bubble: {
    dragTitle: "拖动气泡也可以移动小番茄",
  },
  /** 桌宠本体的无障碍标签与操作描述。 */
  pet: {
    ariaLabel: (name: string) => `和${name}说话；按住拖动可移动`,
    ariaDescription: "单击摸摸，双击展开或收起信息，按住拖动，右键打开互动；键盘 Enter 或空格切换信息",
  },
  /** 信息栏页脚：完成次数、互动/设置入口与收起按钮。 */
  footer: {
    progress: (completed: number, stage: string) => `已完成 ${completed} 次 · ${stage}`,
    interactions: "互动",
    settings: "设置",
    collapse: "收起",
    openInteractionsAria: "打开互动",
    openSettingsAria: "打开设置",
    settingsTitle: "设置",
    collapseAria: "收起信息栏",
  },
  /** 提醒面板：标题、延后状态与延后分钟数。 */
  reminder: {
    panelAria: (name: string) => `${name}的提醒`,
    snoozed: (summary: string) => `已延后，${summary}`,
    snoozeOptionsAria: "延后提醒时间",
    snoozeMinutes: (minutes: number) => `${minutes} 分钟`,
  },
  /** 互动面板的标题、选项标签、两行提示与关闭按钮。 */
  interactions: {
    panelAria: "伙伴互动",
    title: (name: string) => `和${name}待一会儿`,
    closeAria: "关闭互动",
    options: {
      pet: "摸摸",
      wave: "打招呼",
      stretch: "伸懒腰",
    },
    hintFirst: "点击角色也能摸摸它，按住可以拖动。",
    hintSecond: "互动不会暂停或重置你的计时。",
  },
  /** 退出与结束本轮的确认对话框。 */
  dialogs: {
    quit: {
      title: "退出小番茄",
      confirm: "保存并退出",
      body: "先休息一下？计时进度会保存，下次回来可以继续。",
    },
    reset: {
      title: "结束这一轮？",
      cancel: "继续这一轮",
      confirm: "结束并重置",
      body: "这一轮不会计入已完成次数。想稍后继续，可以先取消再暂停。",
    },
  },
} as const;

/**
 * 设置窗口“通用”页底部的「关于小番茄」卡：标题、版本、本地优先说明与更新入口。
 *
 * 更新入口只是纯文本：小番茄不检查更新、不打开浏览器，也不把地址渲染成可点击链接。
 * 地址刻意不写协议头，既避免被误点成外链，也守住本地优先的工程闸门。
 */
export const aboutUiLines = {
  title: "关于小番茄",
  versionLabel: (version: string) => `版本 ${version}`,
  /** `getVersion()` 读不到（或超时）时显示的占位符。 */
  unknownVersion: "—",
  localFirst: [
    "设置、计时和专注记录都保存在这台电脑。",
    "不需要登录，也不会上传或同步到别处。",
    "所有功能都在本机运行，不依赖网络。",
  ],
  updateNote: "新版本到发布页手动下载，覆盖安装就好。",
  releaseLabel: "发布页",
  releaseAddress: "github.com/WangXianan456/LittleTomato",
  releaseHint: "更新在 Releases 页，用浏览器自己打开。",
} as const;

/**
 * 设置窗口“角色包”页：只做 manifest 格式校验与本地清单管理。
 *
 * 这一页不加载、不解压、也不渲染外部角色，所以文案必须明确写出“暂不支持切换
 * 角色”，避免把“格式通过”误读成“角色已经可用”。条件列表里的问题正文由
 * `characterPack.ts` 的校验器返回，逐行完整展示；这里只登记固定的前缀与标签。
 */
export const packUiLines = {
  /** 设置导航里的 tab 标签。 */
  tabLabel: "角色包",
  title: "角色包",
  subtitle: "只校验 JSON 清单的格式，不加载也不渲染外部角色。",
  disclaimer: "暂不支持切换角色：这里只记录格式校验结果。",
  empty: "还没有导入过角色包。",
  importTitle: "导入角色包清单",
  importHint: "只读取文本做格式校验，不上传、不解压、不加载。",
  importButton: "选择角色包清单…",
  importing: "正在校验…",
  tooLarge: "文件太大了，清单文本应小于 256 KB。",
  readFailed: "没能读取这个文件，请重试。",
  unknownTime: "未知时间",
  remove: "移除",
  /** 移除按钮的无障碍名称：带角色包名称，避免一排“移除”分不清。 */
  removeAria: (name: string) => `移除 ${name}`,
  /** 与 `PackEntry.status` 一一对应。 */
  status: {
    valid: "格式通过",
    invalid: "格式有问题",
  },
  labels: {
    version: "版本",
    author: "作者",
    license: "许可",
    checkedAt: "校验时间",
  },
  issues: {
    label: "校验问题",
    /** 每条问题的前缀；校验器返回的问题正文作为数据逐行完整展示。 */
    prefix: (index: number, code: string) => `问题 ${index}：${code}`,
  },
  /** 导入结果消息模板：成功一条、失败一条。 */
  importValid: (name: string, version: string) => `格式通过：${name} ${version}。`,
  importInvalid: (count: number) => `发现 ${count} 个格式问题，已记入清单。`,
  importFailed: "暂时无法保存角色包清单，请重试。",
  /** 校验器读不出名称 / 版本 / 作者 / 许可时的占位文案。 */
  importUnnamed: "未命名的角色包",
  importUnknown: "—",
  /** 清单上限说明。 */
  listLimit: (limit: number) => `最多保留 ${limit} 个角色包，更早的会自动移除。`,
  /** 清单读不回来时的恢复提示与操作。 */
  storeCorrupt: "角色包清单读不出来，可清空后重新导入。",
  clearList: "清空清单",
  clearDone: "清单已清空。",
  /** 导入压缩提示：被淘汰的条数 / 被省略的问题条数。 */
  evicted: (count: number) => `已移除最旧的 ${count} 条记录。`,
  issuesTruncated: (count: number) => `问题过多，已省略 ${count} 条。`,
  /** 清单汇总：共 N 个，通过 X，有问题 Y。 */
  summary: (total: number, valid: number, invalid: number) => `共 ${total} 个，通过 ${valid}，有问题 ${invalid}`,
} as const;

/** 按码点计数，emoji 不会被算成两个字符。 */
export function lineLength(line: string) {
  return [...line].length;
}

/** 返回第一个问题；没有问题返回 null。`max` 默认是长句上限。 */
export function validateLine(line: unknown, max: number = MAX_LINE_CHARS): string | null {
  if (typeof line !== "string") return "台词必须是字符串";
  const text = line.trim();
  if (!text) return "台词不能为空";
  if (text !== line) return `台词首尾不要留空白：${text}`;
  if (lineLength(text) > max) return `台词超过 ${max} 字：${text}`;
  if (/<[^>]*>/.test(text)) return `台词不能包含 HTML 标签：${text}`;
  // 控制字符会破坏气泡排版；换行与制表符也不在允许范围内。
  if (/[\u0000-\u001f]/.test(text)) return `台词不能包含控制字符：${text}`;
  return null;
}

/** 把模板表展开成具体台词，供校验与测试使用。 */
export function expandTemplates(
  templates: Record<string, (name: string) => string>,
  names: readonly string[],
) {
  const result: string[] = [];
  for (const template of Object.values(templates)) {
    for (const name of names) result.push(template(name));
  }
  return result;
}

export type LineIssue = { where: string; line: string; problem: string };

function collectTable(
  table: Record<string, unknown>,
  prefix: string,
  max: number,
  push: (where: string, line: unknown, max: number) => void,
) {
  for (const [key, value] of Object.entries(table)) {
    if (typeof value === "string") push(`${prefix}.${key}`, value, max);
    else if (value && typeof value === "object") collectTable(value as Record<string, unknown>, `${prefix}.${key}`, max, push);
  }
}

/**
 * 校验整个内容表：返回全部问题与检查过的条目数。
 * 除了逐条格式，还检查角色覆盖是否完整（每位角色都有问候、互动台词，且没有多余的角色键）。
 */
export function validateContent(): { issues: LineIssue[]; checked: number } {
  const issues: LineIssue[] = [];
  let checked = 0;
  const check = (where: string, line: unknown, max: number = MAX_LINE_CHARS) => {
    checked++;
    const problem = validateLine(line, max);
    if (problem) issues.push({ where, line: typeof line === "string" ? line : String(line), problem });
  };

  for (const character of characters) {
    check(`characters.${character.id}.name`, character.name, MAX_SHORT_CHARS);
    check(`characters.${character.id}.subtitle`, character.subtitle, MAX_LINE_CHARS);
  }

  collectTable(characterLines, "characterLines", MAX_LINE_CHARS, check);
  collectTable(interactionLines, "interactionLines", MAX_LINE_CHARS, check);
  collectTable(recoveryLines, "recoveryLines", MAX_LINE_CHARS, check);
  collectTable(speechLines, "speechLines", MAX_LINE_CHARS, check);
  collectTable(reminderActionLines, "reminderActionLines", MAX_SHORT_CHARS, check);

  for (const [key, value] of Object.entries(restRitualLines)) {
    if (typeof value === "string") check(`restRitualLines.${key}`, value);
  }
  collectTable(restRitualLines.steps, "restRitualLines.steps", MAX_LINE_CHARS, check);
  collectTable(restRitualLines.actions, "restRitualLines.actions", MAX_SHORT_CHARS, check);

  for (const [key, value] of Object.entries(onboardingUiLines)) {
    if (typeof value === "string") check(`onboardingUiLines.${key}`, value);
  }
  for (const total of [1, 3]) {
    for (const index of [1, 2, 3]) {
      if (index <= total) check(`onboardingUiLines.stepOf(${index},${total})`, onboardingUiLines.stepOf(index, total), MAX_LINE_CHARS);
    }
  }
  collectTable(onboardingUiLines.steps, "onboardingUiLines.steps", MAX_LINE_CHARS, check);
  collectTable(onboardingUiLines.actions, "onboardingUiLines.actions", MAX_SHORT_CHARS, check);
  collectTable(onboardingUiLines.asks, "onboardingUiLines.asks", MAX_LINE_CHARS, check);

  for (const [key, value] of Object.entries(growthUiLines)) {
    if (typeof value === "string") check(`growthUiLines.${key}`, value);
  }
  collectTable(growthUiLines.stages, "growthUiLines.stages", MAX_SHORT_CHARS, check);
  collectTable(growthUiLines.stageNotes, "growthUiLines.stageNotes", MAX_LINE_CHARS, check);
  collectTable(growthUiLines.labels, "growthUiLines.labels", MAX_SHORT_CHARS, check);

  for (const [key, value] of Object.entries(ambientUiLines)) {
    check(`ambientUiLines.${key}`, value);
  }

  collectTable(celebrationUiLines.stageUpBodies, "celebrationUiLines.stageUpBodies", MAX_LINE_CHARS, check);
  check("celebrationUiLines.firstFocus", celebrationUiLines.firstFocus);
  check("celebrationUiLines.close", celebrationUiLines.close, MAX_SHORT_CHARS);

  const names = characters.map(item => item.name);

  for (const [key, value] of Object.entries(petWindowLines.timerStates)) {
    check(`petWindowLines.timerStates.${key}`, value, MAX_SHORT_CHARS);
  }
  for (const [key, value] of Object.entries(petWindowLines.timerButtons)) {
    check(`petWindowLines.timerButtons.${key}`, value, MAX_SHORT_CHARS);
  }
  for (const [key, value] of Object.entries(petWindowLines.timerCard)) {
    check(`petWindowLines.timerCard.${key}`, value, MAX_SHORT_CHARS);
  }
  check("petWindowLines.bubble.dragTitle", petWindowLines.bubble.dragTitle);
  for (const name of names) {
    check(`petWindowLines.pet.ariaLabel(${name})`, petWindowLines.pet.ariaLabel(name));
    check(`petWindowLines.reminder.panelAria(${name})`, petWindowLines.reminder.panelAria(name));
    check(`petWindowLines.interactions.title(${name})`, petWindowLines.interactions.title(name));
  }
  check("petWindowLines.pet.ariaDescription", petWindowLines.pet.ariaDescription, MAX_ARIA_CHARS);
  for (const completed of [0, 3]) {
    for (const stage of Object.values(growthUiLines.stages)) {
      check(`petWindowLines.footer.progress(${completed},${stage})`, petWindowLines.footer.progress(completed, stage));
    }
  }
  check("petWindowLines.footer.interactions", petWindowLines.footer.interactions, MAX_SHORT_CHARS);
  check("petWindowLines.footer.settings", petWindowLines.footer.settings, MAX_SHORT_CHARS);
  check("petWindowLines.footer.collapse", petWindowLines.footer.collapse, MAX_SHORT_CHARS);
  check("petWindowLines.footer.openInteractionsAria", petWindowLines.footer.openInteractionsAria, MAX_SHORT_CHARS);
  check("petWindowLines.footer.openSettingsAria", petWindowLines.footer.openSettingsAria, MAX_SHORT_CHARS);
  check("petWindowLines.footer.settingsTitle", petWindowLines.footer.settingsTitle, MAX_SHORT_CHARS);
  check("petWindowLines.footer.collapseAria", petWindowLines.footer.collapseAria, MAX_SHORT_CHARS);
  for (const minutes of [5, 10, 15]) {
    check(`petWindowLines.reminder.snoozed(${minutes})`, petWindowLines.reminder.snoozed(snoozeLines.remaining(minutes)));
    check(`petWindowLines.reminder.snoozeMinutes(${minutes})`, petWindowLines.reminder.snoozeMinutes(minutes), MAX_SHORT_CHARS);
  }
  check("petWindowLines.reminder.snoozeOptionsAria", petWindowLines.reminder.snoozeOptionsAria, MAX_SHORT_CHARS);
  check("petWindowLines.interactions.panelAria", petWindowLines.interactions.panelAria, MAX_SHORT_CHARS);
  check("petWindowLines.interactions.closeAria", petWindowLines.interactions.closeAria, MAX_SHORT_CHARS);
  for (const [key, value] of Object.entries(petWindowLines.interactions.options)) {
    check(`petWindowLines.interactions.options.${key}`, value, MAX_SHORT_CHARS);
  }
  check("petWindowLines.interactions.hintFirst", petWindowLines.interactions.hintFirst);
  check("petWindowLines.interactions.hintSecond", petWindowLines.interactions.hintSecond);
  for (const key of ["title", "confirm"] as const) {
    check(`petWindowLines.dialogs.quit.${key}`, petWindowLines.dialogs.quit[key], MAX_SHORT_CHARS);
  }
  check("petWindowLines.dialogs.quit.body", petWindowLines.dialogs.quit.body);
  for (const key of ["title", "cancel", "confirm"] as const) {
    check(`petWindowLines.dialogs.reset.${key}`, petWindowLines.dialogs.reset[key], MAX_SHORT_CHARS);
  }
  check("petWindowLines.dialogs.reset.body", petWindowLines.dialogs.reset.body);

  check("aboutUiLines.title", aboutUiLines.title);
  for (const version of ["1.5.0", "10.2.3"]) {
    check(`aboutUiLines.versionLabel(${version})`, aboutUiLines.versionLabel(version));
  }
  check("aboutUiLines.unknownVersion", aboutUiLines.unknownVersion, MAX_SHORT_CHARS);
  for (const [index, line] of aboutUiLines.localFirst.entries()) {
    check(`aboutUiLines.localFirst[${index}]`, line);
  }
  check("aboutUiLines.updateNote", aboutUiLines.updateNote);
  check("aboutUiLines.releaseLabel", aboutUiLines.releaseLabel, MAX_SHORT_CHARS);
  check("aboutUiLines.releaseAddress", aboutUiLines.releaseAddress);
  check("aboutUiLines.releaseHint", aboutUiLines.releaseHint);

  // 角色包页：静态文案逐条登记，模板按样例参数展开后同样受长度契约约束。
  collectTable(packUiLines, "packUiLines", MAX_LINE_CHARS, check);
  for (const name of ["示例角色", "Sample Pack"]) {
    check(`packUiLines.removeAria(${name})`, packUiLines.removeAria(name));
  }
  for (const code of ["REQUIRED", "INVALID_JSON"]) {
    check(`packUiLines.issues.prefix(1,${code})`, packUiLines.issues.prefix(1, code));
  }
  for (const [name, version] of [["示例角色", "1.0.0"], ["Sample Pack", "2.3.4-beta.1"]]) {
    check(`packUiLines.importValid(${name},${version})`, packUiLines.importValid(name, version));
  }
  for (const count of [1, 3, 20]) {
    check(`packUiLines.importInvalid(${count})`, packUiLines.importInvalid(count));
  }
  check("packUiLines.listLimit(20)", packUiLines.listLimit(20));
  for (const count of [1, 3, 20]) {
    check(`packUiLines.evicted(${count})`, packUiLines.evicted(count));
    check(`packUiLines.issuesTruncated(${count})`, packUiLines.issuesTruncated(count));
  }
  for (const [total, valid, invalid] of [[1, 1, 0], [3, 1, 2], [20, 12, 8]]) {
    check(`packUiLines.summary(${total},${valid},${invalid})`, packUiLines.summary(total, valid, invalid));
  }

  for (const [key, template] of Object.entries(reminderTemplates)) {
    for (const name of names) check(`reminderTemplates.${key}(${name})`, template(name));
  }
  for (const [key, template] of Object.entries(followUpReminderTemplates)) {
    for (const name of names) check(`followUpReminderTemplates.${key}(${name})`, template(name));
  }
  for (const minutes of [1, 5, 10, 15, 60]) {
    check(`snoozeLines.remaining(${minutes})`, snoozeLines.remaining(minutes), MAX_LINE_CHARS);
  }
  check("snoozeLines.soon", snoozeLines.soon);

  const ids = new Set(characters.map(item => item.id));
  for (const id of ids) {
    for (const table of [characterLines, interactionLines]) {
      if (!(id in table)) issues.push({ where: `table.${id}`, line: "", problem: `缺少角色 ${id} 的台词` });
    }
  }
  for (const table of [characterLines, interactionLines]) {
    for (const id of Object.keys(table)) {
      if (!ids.has(id as (typeof characters)[number]["id"])) {
        issues.push({ where: `table.${id}`, line: "", problem: `角色 ${id} 不在角色表中` });
      }
    }
  }
  return { issues, checked };
}
