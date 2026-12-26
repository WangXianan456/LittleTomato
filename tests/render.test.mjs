/**
 * 服务端渲染（SSR）回归测试：夜间新增的浮层 / 卡片在没有 DOM 的环境下仍然
 * 能渲染（不抛异常），并保留关键语义、aria 契约与登记文案。
 *
 * 为什么需要自定义 loader：
 * - 组件是 `.tsx`（TypeScript + JSX），Node 原生只做类型剥离，不能处理 JSX；
 * - 组件同时 `import "./xxx.css"`，Node 无法加载样式表。
 * 这里用仓库已有的 `typescript` devDependency 在内存里把 `.tsx` 转译成 ESM，
 * 并把 `.css` 映射成空模块；不引入 jsdom、不生成构建产物、不改任何组件源码。
 *
 * 约定：
 * - 只断言结构 / aria / 文案，不写死 `useId` 生成的 id 值（SSR 下带前缀）；
 * - 所有文案断言都从 `lines.ts` 的登记表取值，不在测试里抄写字符串；
 * - 渲染本身异常视为回归（失败），不会用 skip 掩盖；只有「组件根本无法在无
 *   DOM 环境加载」这一环境限制才会 `t.skip`。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** 组件源码目录，动态 import 用。 */
const SOURCE_DIR = new URL("../src/", import.meta.url);
const loadSource = file => import(new URL(file, SOURCE_DIR).href);

/**
 * 注册模块钩子：让 Node 直接加载 `.tsx` 与 `.css`。
 * - resolve：组件里有 `import { x } from "./lines"` 这类无扩展名导入，补 .ts/.tsx；
 * - load：`.css` 返回空模块（SSR 不需要样式），`.tsx` 用 typescript 转译成 ESM。
 */
registerHooks({
  resolve(specifier, context, nextResolve) {
    const isRelative = specifier.startsWith(".");
    const hasExtension = /\.[cm]?[jt]sx?$/.test(specifier) || specifier.endsWith(".css") || specifier.endsWith(".json");
    if (isRelative && !hasExtension) {
      for (const candidate of [".ts", ".tsx"]) {
        try {
          return nextResolve(specifier + candidate, context);
        } catch {
          // 换下一个扩展名再试；都失败则由默认解析器报错。
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) {
      return { format: "module", source: "export default {};", shortCircuit: true };
    }
    if (url.endsWith(".tsx")) {
      const fileName = fileURLToPath(url);
      const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
        fileName,
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

// react / react-dom 是直接依赖，先在顶层加载；组件在各自用例里加载，便于区分
// 「环境无法加载」与「渲染回归」。
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");

// 纯逻辑模块由 Node 原生类型剥离直接加载（现有测试也是这样 import 的）。
const growth = await loadSource("growth.ts");
const growthViewModule = await loadSource("growthView.ts");
const lines = await loadSource("lines.ts");
const restRitual = await loadSource("restRitual.ts");
const restRitualViewModule = await loadSource("restRitualView.ts");
const onboarding = await loadSource("onboarding.ts");
const onboardingViewModule = await loadSource("onboardingView.ts");
const celebrationMoments = await loadSource("celebrationMoments.ts");
const growthStatsModule = await loadSource("growthStats.ts");

const { INITIAL_ENERGY, MAX_ENERGY, MIN_ENERGY, createInitialGrowthState } = growth;
const { growthView } = growthViewModule;
const { growthStats } = growthStatsModule;
const { growthUiLines, restRitualLines, onboardingUiLines, celebrationUiLines, aboutUiLines, reminderActionLines } = lines;
const { REST_RITUAL_STEPS, startRestRitual, tickRestRitual, finishRestRitual } = restRitual;
const { restRitualView } = restRitualViewModule;
const { onboardingSteps, onboardingAskPriority } = onboarding;
const { onboardingView } = onboardingViewModule;
const { celebrationForStageUp, celebrationForFirstFocus } = celebrationMoments;

const noop = () => {};

/** 在无 DOM 环境加载 .tsx；真的加载不了时跳过并记录原因（不掩盖渲染回归）。 */
async function loadComponent(t, file) {
  try {
    return await loadSource(file);
  } catch (error) {
    t.skip(`组件在无 DOM 的 SSR 环境无法加载：${file}（${error instanceof Error ? error.message : String(error)}）`);
    return null;
  }
}

/** 唯一的渲染入口：任何渲染异常都会让用例失败，这正是我们要锁住的「不会崩」。 */
function render(element) {
  return renderToStaticMarkup(element);
}

function countOf(haystack, needle) {
  if (needle === "") return 0;
  return haystack.split(needle).length - 1;
}

/** 解析一个开标签里的属性，避免依赖属性顺序或 id 具体值。 */
function readAttributes(tagText) {
  const attributes = {};
  for (const match of tagText.matchAll(/([a-zA-Z][a-zA-Z0-9_-]*)="([^"]*)"/g)) attributes[match[1]] = match[2];
  return attributes;
}

/** 所有开标签（含位置），用于按 role/class/id 定位并做位置比较。 */
function openingTags(html) {
  return [...html.matchAll(/<[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?>/g)].map(match => ({
    text: match[0],
    attrs: readAttributes(match[0]),
    index: match.index ?? 0,
  }));
}

function tagsWithRole(html, role) {
  return openingTags(html).filter(tag => tag.attrs.role === role);
}

/** 所有按钮：属性、可见标签与位置；不依赖 useId 生成的 id。 */
function buttonElements(html) {
  return [...html.matchAll(/<button\b[^>]*>[^<]*<\/button>/g)].map(match => ({
    attrs: readAttributes(match[0]),
    label: match[0].replace(/<button\b[^>]*>/, "").replace("</button>", ""),
    index: match.index ?? 0,
  }));
}

/** 全部进度条的属性（role="progressbar" 的元素）。 */
function progressbars(html) {
  return tagsWithRole(html, "progressbar").map(tag => tag.attrs);
}

/** 构造成长快照：以空档案为底，只覆盖用例关心的字段；stage 由 growth 推导，这里不写死。 */
function growthState(overrides) {
  return { ...createInitialGrowthState(), ...overrides };
}

/**
 * GrowthPanel：五个状态（sprout / leaf / flower 低精力 / fruit / null）。
 * 每个状态都必须渲染两条进度条（成长与精力）与登记文案，且不抛异常。
 */
test("GrowthPanel SSR：五种成长状态都渲染两条 aria-valuetext 进度条与登记文案", async t => {
  const module = await loadComponent(t, "GrowthPanel.tsx");
  if (module === null) return;
  const { default: GrowthPanel } = module;

  const cases = [
    { name: "null（未读到存档）", view: growthView(null) },
    { name: "sprout", view: growthView(growthState({ growth: 10, energy: 70 })) },
    { name: "leaf", view: growthView(growthState({ growth: 40, energy: 80, focusCompleted: 2, breakCompleted: 1 })) },
    { name: "flower（低精力）", view: growthView(growthState({ growth: 100, energy: 5, focusCompleted: 3 })) },
    { name: "fruit", view: growthView(growthState({ growth: 300, energy: 80, focusCompleted: 20 })) },
  ];

  for (const { name, view } of cases) {
    const html = render(React.createElement(GrowthPanel, { view }));
    const growthPercent = Math.round(view.progress * 100);

    // 阶段名 / 说明 / 精力提示都来自 lines.ts 的登记表（view 只是搬运）。
    assert.equal(view.stageLabel, growthUiLines.stages[view.stage], `${name}：阶段名应取自 growthUiLines.stages`);
    assert.equal(view.stageNote, growthUiLines.stageNotes[view.stage], `${name}：阶段说明应取自 growthUiLines.stageNotes`);

    const bars = progressbars(html);
    assert.equal(bars.length, 2, `${name}：应渲染成长与精力两条 role="progressbar"`);
    const [growthBar, energyBar] = bars;

    // 成长条：百分比文案。
    assert.equal(growthBar["aria-label"], view.growthLabel, `${name}：成长条标签来自 view`);
    assert.equal(growthBar["aria-valuetext"], `${growthPercent}%`, `${name}：成长条 aria-valuetext`);
    assert.equal(growthBar["aria-valuenow"], String(growthPercent), `${name}：成长条 aria-valuenow`);
    assert.equal(growthBar["aria-valuemin"], "0", `${name}：成长条 aria-valuemin`);
    assert.equal(growthBar["aria-valuemax"], "100", `${name}：成长条 aria-valuemax`);

    // 精力条：`能量 / 上限` 文案（第二条 aria-valuetext）。
    const energyText = `${view.energy} / ${MAX_ENERGY}`;
    assert.equal(energyBar["aria-label"], view.energyLabel, `${name}：精力条标签来自 view`);
    assert.equal(energyBar["aria-valuetext"], energyText, `${name}：精力条 aria-valuetext`);
    assert.equal(energyBar["aria-valuenow"], String(view.energy), `${name}：精力条 aria-valuenow`);
    assert.equal(energyBar["aria-valuemin"], String(MIN_ENERGY), `${name}：精力条 aria-valuemin`);
    assert.equal(energyBar["aria-valuemax"], String(MAX_ENERGY), `${name}：精力条 aria-valuemax`);

    // 结构：阶段卡、两条进度条轨道、精力提示。
    assert.ok(html.includes(`<span class="growth-stage-label">${view.stageLabel}</span>`), `${name}：阶段文案节点`);
    assert.ok(html.includes(`<p class="growth-stage-note">${view.stageNote}</p>`), `${name}：阶段说明节点`);
    assert.ok(html.includes(`<p class="growth-energy-note">${view.energyNote}</p>`), `${name}：精力提示节点`);
    assert.equal(
      html.includes(`data-needs-rest="${view.needsRest ? "true" : "false"}"`),
      true,
      `${name}：data-needs-rest 必须跟随 view.needsRest`,
    );
    assert.equal(countOf(html, '<div class="growth-meter-track"'), 2, `${name}：两条进度条轨道`);

    // 下一阶段：只有非最高阶段才显示箭头；fruit 不能渲染下一阶段。
    if (view.nextStageLabel === null) {
      assert.equal(html.includes("growth-next-stage"), false, `${name}：最高阶段不应有下一阶段`);
      assert.equal(html.includes("→"), false, `${name}：最高阶段不应有阶段箭头`);
    } else {
      assert.ok(
        html.includes(`<span class="growth-next-stage"><span aria-hidden="true">→</span>${view.nextStageLabel}</span>`),
        `${name}：应渲染登记表里的下一阶段名`,
      );
    }

    // 标题与副标题来自 growthUiLines。
    assert.ok(html.includes(`>${growthUiLines.title}</h2>`), `${name}：标题来自 growthUiLines.title`);
    assert.ok(html.includes(`>${growthUiLines.subtitle}</p>`), `${name}：副标题来自 growthUiLines.subtitle`);
  }
});

/**
 * GrowthPanel：aria-labelledby 必须解析到真实标题；关闭按钮只在传入 onClose 时出现。
 * id 由 useId 生成、SSR 下带前缀，所以只验证「引用能解析到元素」，不写死 id。
 */
test("GrowthPanel SSR：aria-labelledby 指向真实标题 id，关闭按钮仅在传入 onClose 时出现", async t => {
  const module = await loadComponent(t, "GrowthPanel.tsx");
  if (module === null) return;
  const { default: GrowthPanel } = module;
  const view = growthView(growthState({ growth: 40, energy: 80 }));

  const html = render(React.createElement(GrowthPanel, { view, onClose: noop }));
  const panel = openingTags(html).find(tag => tag.attrs.class === "growth-panel");
  assert.ok(panel, "应渲染 section.growth-panel");
  const headingId = panel.attrs["aria-labelledby"];
  assert.ok(headingId && headingId.length > 0, "面板必须用 aria-labelledby 关联标题");

  // 引用必须恰好解析到一个元素（h2），不依赖 id 的字面值。
  assert.equal(countOf(html, `id="${headingId}"`), 1, "aria-labelledby 必须指向唯一 id");
  const heading = openingTags(html).find(tag => tag.attrs.id === headingId);
  assert.ok(heading, "aria-labelledby 指向的元素必须存在");
  assert.ok(heading.text.startsWith("<h2"), "aria-labelledby 应指向 h2 标题");
  assert.ok(html.includes(`id="${headingId}">${growthUiLines.title}</h2>`), "标题文案必须来自 growthUiLines.title");

  // 关闭按钮：文案来自登记表，且不放在错误的位置外（面板内部即可）。
  const closeButtons = buttonElements(html).filter(button => button.attrs.class === "growth-panel-close");
  assert.equal(closeButtons.length, 1, "传入 onClose 时应有一个关闭按钮");
  assert.equal(closeButtons[0].label, restRitualLines.actions.done, "关闭按钮文案应复用登记的完成标签");
  assert.equal(buttonElements(html).length, 1, "面板内只应有这一个按钮");

  // 不传 onClose 时不渲染按钮：SSR 不会凭空出现交互控件。
  const withoutClose = render(React.createElement(GrowthPanel, { view }));
  assert.equal(buttonElements(withoutClose).length, 0, "不传 onClose 时不应渲染按钮");
  assert.equal(withoutClose.includes("growth-panel-close"), false, "不传 onClose 时不应渲染关闭按钮类");
});

/**
 * RestRitualPanel：running（第 2 步）。
 * 断言对话框语义、进度条 aria-valuetext、步骤文案与来自 view.actions 的按钮。
 */
test("RestRitualPanel SSR：running 第 2 步保留 dialog 语义、进度文案与步骤按钮", async t => {
  const module = await loadComponent(t, "RestRitualPanel.tsx");
  if (module === null) return;
  const { default: RestRitualPanel } = module;

  const state = tickRestRitual(startRestRitual(), REST_RITUAL_STEPS[0].durationSeconds + 1);
  const view = restRitualView(state);
  assert.equal(view.status, "running", "第 2 步应仍处于 running");
  assert.equal(view.stepIndex, 1, "构造的状态应停在第 2 步");

  const html = render(React.createElement(RestRitualPanel, {
    view,
    reducedMotion: false,
    onSkipStep: noop,
    onFinishEarly: noop,
    onRestart: noop,
    onDone: noop,
  }));

  // 对话框契约：role/aria-modal 与标题、描述的 id 引用（id 值不写死）。
  const dialogs = tagsWithRole(html, "dialog");
  assert.equal(dialogs.length, 1, "应有一个 role=\"dialog\"");
  assert.equal(dialogs[0].attrs["aria-modal"], "true", "模态对话框需要 aria-modal=\"true\"");
  const titleId = dialogs[0].attrs["aria-labelledby"];
  const subtitleId = dialogs[0].attrs["aria-describedby"];
  assert.ok(titleId && subtitleId, "对话框必须用 aria-labelledby/aria-describedby 关联标题与副标题");
  assert.equal(countOf(html, `id="${titleId}"`), 1, "aria-labelledby 必须解析到唯一标题");
  assert.equal(countOf(html, `id="${subtitleId}"`), 1, "aria-describedby 必须解析到唯一副标题");
  assert.ok(html.includes(`id="${titleId}">${view.title}</h2>`), "标题文案来自 restRitualLines");
  assert.ok(html.includes(`id="${subtitleId}">${view.subtitle}</p>`), "副标题文案来自 restRitualLines");

  // 进度条：百分比 aria-valuetext，标签沿用标题 id。
  const bars = progressbars(html);
  assert.equal(bars.length, 1, "应有一个仪式进度条");
  const percent = Math.round(view.progress * 100);
  assert.equal(bars[0]["aria-valuetext"], `${percent}%`, "进度条 aria-valuetext 应为百分比");
  assert.equal(bars[0]["aria-valuenow"], String(percent), "进度条 aria-valuenow 应与文案一致");
  assert.equal(bars[0]["aria-valuemin"], "0", "进度条 aria-valuemin");
  assert.equal(bars[0]["aria-valuemax"], "100", "进度条 aria-valuemax");
  assert.equal(bars[0]["aria-labelledby"], titleId, "进度条应复用对话框标题作为标签");

  // 步骤文案：计数器、标题、引导都来自 view（view 又取自 restRitualLines）。
  const step = REST_RITUAL_STEPS[view.stepIndex];
  assert.equal(view.stepTitle, restRitualLines.steps[step.id].title, "第 2 步标题应取登记表");
  assert.equal(view.stepGuidance, restRitualLines.steps[step.id].guidance, "第 2 步引导应取登记表");
  assert.ok(html.includes(`<span class="rest-ritual-counter">${view.stepIndex + 1} / ${view.stepCount}</span>`), "步骤计数");
  assert.ok(html.includes(`<h3 class="rest-ritual-step-title">${view.stepTitle}</h3>`), "步骤标题节点");
  assert.ok(html.includes(`<p class="rest-ritual-guidance">${view.stepGuidance}</p>`), "步骤引导节点");
  assert.equal(countOf(html, 'aria-live="polite"'), 1, "running 时步骤区应是唯一的 polite live region");
  assert.equal(html.includes("rest-ritual-outcome"), false, "running 时不应渲染结果区");

  // 按钮文案来自 view.actions（顺序：主操作 skipStep、次操作 finishEarly）。
  const buttons = buttonElements(html);
  assert.deepEqual(buttons.map(button => button.label), [view.actions.skipStep, view.actions.finishEarly], "running 按钮应来自 view.actions");
  assert.equal(buttons[0].attrs.class, "rest-ritual-primary", "跳过这一步应是主操作");
  assert.equal(buttons[1].attrs.class, "rest-ritual-quiet", "提前结束应是静默操作");

  // 免责说明与不适提示都来自登记表。
  assert.ok(html.includes(view.disclaimer), "应渲染 disclaimer");
  assert.ok(html.includes(view.discomfort), "应渲染 discomfort");
  assert.equal(html.includes("is-running"), true, "running 状态类");
});

/**
 * RestRitualPanel：completed / ended 的结局文案与按钮都来自 view.actions，
 * 且不再渲染运行中的步骤区（两个分支互斥）。
 */
test("RestRitualPanel SSR：completed 与 ended 渲染中性结局文案，按钮来自 view.actions", async t => {
  const module = await loadComponent(t, "RestRitualPanel.tsx");
  if (module === null) return;
  const { default: RestRitualPanel } = module;

  const running = tickRestRitual(startRestRitual(), REST_RITUAL_STEPS[0].durationSeconds + 1);
  const cases = [
    { name: "completed", state: finishRestRitual(running, "completed") },
    { name: "ended", state: finishRestRitual(running, "ended") },
  ];

  for (const { name, state } of cases) {
    const view = restRitualView(state);
    assert.equal(view.status, name, `${name}：状态应保持`);
    assert.equal(
      view.outcomeTitle,
      name === "completed" ? restRitualLines.completedTitle : restRitualLines.endedTitle,
      `${name}：结局标题来自 restRitualLines`,
    );
    assert.equal(
      view.outcomeMessage,
      name === "completed" ? restRitualLines.completedMessage : restRitualLines.endedMessage,
      `${name}：结局正文来自 restRitualLines`,
    );

    const html = render(React.createElement(RestRitualPanel, {
      view,
      reducedMotion: true,
      onSkipStep: noop,
      onFinishEarly: noop,
      onRestart: noop,
      onDone: noop,
    }));

    const dialogs = tagsWithRole(html, "dialog");
    assert.equal(dialogs.length, 1, `${name}：仍应是模态对话框`);
    assert.equal(dialogs[0].attrs["aria-modal"], "true", `${name}：aria-modal`);
    assert.ok(html.includes(`is-${name}`), `${name}：结局状态类 is-${name}`);
    assert.equal(html.includes("is-reduced-motion"), true, `${name}：reducedMotion 应体现在类名上`);

    // 结局区：标题/正文都是 view 字段。
    assert.ok(html.includes(`<h3 class="rest-ritual-outcome-title">${view.outcomeTitle}</h3>`), `${name}：结局标题节点`);
    assert.ok(html.includes(`<p class="rest-ritual-outcome-message">${view.outcomeMessage}</p>`), `${name}：结局正文节点`);
    assert.equal(countOf(html, 'aria-live="polite"'), 1, `${name}：结局区应是唯一的 polite live region`);

    // 不再显示运行中的步骤内容，也不显示跳过/提前结束。
    assert.equal(html.includes("rest-ritual-step-title"), false, `${name}：不应再渲染步骤标题`);
    assert.equal(html.includes("rest-ritual-counter"), false, `${name}：不应再渲染步骤计数`);
    assert.equal(html.includes(`>${view.actions.skipStep}<`), false, `${name}：不应再显示跳过这一步`);
    assert.equal(html.includes(`>${view.actions.finishEarly}<`), false, `${name}：不应再显示提前结束`);

    // 按钮顺序：次操作 restart、主操作 done；文案全部来自 view.actions。
    const buttons = buttonElements(html);
    assert.deepEqual(buttons.map(button => button.label), [view.actions.restart, view.actions.done], `${name}：结局按钮应来自 view.actions`);
    assert.equal(buttons[0].attrs.class, "rest-ritual-quiet", `${name}：再来一次应是静默操作`);
    assert.equal(buttons[1].attrs.class, "rest-ritual-primary", `${name}：完成应是主操作`);
    assert.ok(html.includes(view.disclaimer) && html.includes(view.discomfort), `${name}：免责说明与不适提示仍在`);

    // 进度条在两种结局下都必须合法（不能出现 NaN 或越界百分比）。
    const bars = progressbars(html);
    assert.equal(bars.length, 1, `${name}：仍有一个进度条`);
    assert.match(bars[0]["aria-valuetext"] ?? "", /^\d{1,3}%$/, `${name}：aria-valuetext 必须是整数百分比`);
  }
});

/**
 * OnboardingPanel：step（第 1、3 步）。进度 aria-valuetext 必须是「第 N 步，共 M 步」，
 * 问题/正文与主次按钮标签来自登记表。
 */
test("OnboardingPanel SSR：第 1、3 步的进度文案为“第 N 步，共 M 步”且按钮标签来自登记表", async t => {
  const module = await loadComponent(t, "OnboardingPanel.tsx");
  if (module === null) return;
  const { default: OnboardingPanel } = module;

  const lastIndex = onboardingSteps.length - 1;
  for (const stepIndex of [0, lastIndex]) {
    const stepId = onboardingSteps[stepIndex];
    const view = onboardingView({ kind: "step", stepId, stepIndex });
    assert.equal(view.kind, "step");
    assert.equal(view.title, onboardingUiLines.steps[stepId].title, "步骤标题来自 onboardingUiLines.steps");
    assert.equal(view.body, onboardingUiLines.steps[stepId].body, "步骤正文来自 onboardingUiLines.steps");

    const html = render(React.createElement(OnboardingPanel, {
      view,
      onPrimary: noop,
      onSecondary: noop,
      onAccept: noop,
      onDecline: noop,
    }));

    // 对话框语义（id 引用只验证可解析）。
    const dialogs = tagsWithRole(html, "dialog");
    assert.equal(dialogs.length, 1, `第 ${stepIndex + 1} 步：应有一个 role="dialog"`);
    assert.equal(dialogs[0].attrs["aria-modal"], "true", `第 ${stepIndex + 1} 步：aria-modal`);
    const titleId = dialogs[0].attrs["aria-labelledby"];
    assert.ok(titleId, `第 ${stepIndex + 1} 步：必须用 aria-labelledby 关联标题`);
    assert.equal(countOf(html, `id="${titleId}"`), 1, `第 ${stepIndex + 1} 步：aria-labelledby 应解析到唯一标题`);
    assert.ok(html.includes(`id="${titleId}">${view.title}</h2>`), `第 ${stepIndex + 1} 步：标题文案来自 lines.ts`);

    // 进度：aria-valuetext 是 lines.ts 的 stepOf 模板结果，形如「第 N 步，共 M 步」。
    const bars = progressbars(html);
    assert.equal(bars.length, 1, `第 ${stepIndex + 1} 步：应有一个向导进度条`);
    const stepOf = onboardingUiLines.stepOf(view.stepIndex + 1, view.stepCount);
    assert.match(stepOf, /^第 \d+ 步，共 \d+ 步$/, "stepOf 模板应生成「第 N 步，共 M 步」");
    assert.equal(bars[0]["aria-valuetext"], stepOf, `第 ${stepIndex + 1} 步：aria-valuetext`);
    assert.equal(bars[0]["aria-label"], onboardingUiLines.progressLabel, `第 ${stepIndex + 1} 步：进度条 aria-label`);
    assert.equal(bars[0]["aria-valuenow"], String(Math.round(view.progress * 100)), `第 ${stepIndex + 1} 步：aria-valuenow`);

    // 进度点数量 = 步数；已完成的点数 = 当前步下标；当前点唯一。
    assert.equal(countOf(html, "onboarding-progress-dot"), view.stepCount, `第 ${stepIndex + 1} 步：进度点数量`);
    assert.equal(countOf(html, "is-done"), view.stepIndex, `第 ${stepIndex + 1} 步：已完成点数量`);
    assert.equal(countOf(html, "is-current"), 1, `第 ${stepIndex + 1} 步：当前点唯一`);

    // 正文与主/次按钮标签。
    assert.ok(html.includes(`<p>${view.body}</p>`), `第 ${stepIndex + 1} 步：正文节点`);
    const buttons = buttonElements(html);
    assert.deepEqual(buttons.map(button => button.label), [view.secondaryLabel, view.primaryLabel], `第 ${stepIndex + 1} 步：次操作在前、主操作在后`);
    assert.equal(view.secondaryLabel, onboardingUiLines.actions.skip, "次按钮始终是「先跳过」");
    assert.equal(
      view.primaryLabel,
      stepIndex === lastIndex ? onboardingUiLines.actions.startFocus : onboardingUiLines.actions.next,
      "最后一步用「开始专注」，其余步用「下一步」",
    );
  }
});

/**
 * OnboardingPanel：三类 ask（telemetry / autostart / rating）。
 * 问题文案来自 onboardingUiLines.asks，主/次按钮是 accept/decline 登记标签；
 * ask 不显示进度条（避免把提问伪装成步骤）。
 */
test("OnboardingPanel SSR：三类 ask 的问题文案与主/次按钮标签来自登记表，且没有进度条", async t => {
  const module = await loadComponent(t, "OnboardingPanel.tsx");
  if (module === null) return;
  const { default: OnboardingPanel } = module;

  const questions = new Set();
  for (const ask of onboardingAskPriority) {
    const view = onboardingView({ kind: "ask", ask });
    assert.equal(view.kind, "ask");
    assert.equal(view.question, onboardingUiLines.asks[ask], `${ask}：问题文案来自 onboardingUiLines.asks`);
    assert.equal(view.acceptLabel, onboardingUiLines.actions.accept, `${ask}：接受按钮标签`);
    assert.equal(view.declineLabel, onboardingUiLines.actions.decline, `${ask}：拒绝按钮标签`);
    questions.add(view.question);

    const html = render(React.createElement(OnboardingPanel, {
      view,
      onPrimary: noop,
      onSecondary: noop,
      onAccept: noop,
      onDecline: noop,
    }));

    const dialogs = tagsWithRole(html, "dialog");
    assert.equal(dialogs.length, 1, `${ask}：应有一个对话框`);
    assert.equal(dialogs[0].attrs["aria-modal"], "true", `${ask}：aria-modal`);
    const titleId = dialogs[0].attrs["aria-labelledby"];
    assert.ok(titleId, `${ask}：必须用 aria-labelledby 关联问题`);
    assert.ok(html.includes(`id="${titleId}">${view.question}</h2>`), `${ask}：问题应渲染为标题`);

    // ask 不应带进度条，也不应带步骤进度点。
    assert.equal(progressbars(html).length, 0, `${ask}：ask 不应渲染进度条`);
    assert.equal(html.includes("onboarding-progress"), false, `${ask}：ask 不应渲染进度点`);

    const buttons = buttonElements(html);
    assert.deepEqual(buttons.map(button => button.label), [view.declineLabel, view.acceptLabel], `${ask}：次按钮=先不要、主按钮=好啊`);
    assert.equal(buttons[0].attrs.class, "onboarding-secondary", `${ask}：decline 按钮类`);
    assert.equal(buttons[1].attrs.class, "onboarding-primary", `${ask}：accept 按钮类`);
  }
  assert.equal(questions.size, onboardingAskPriority.length, "三类 ask 必须各有登记问题");
});

/**
 * Celebration：stage_up（leaf）。status 只能出现一次，关闭按钮必须排在 live region 之后；
 * 标题/正文来自 view，不是组件内联文案。
 */
test("Celebration SSR：stage_up 的 status 只出现一次且按钮在 live region 之后", async t => {
  const module = await loadComponent(t, "Celebration.tsx");
  if (module === null) return;
  const { default: Celebration } = module;

  const celebration = celebrationForStageUp(
    growthState({ growth: 0, energy: INITIAL_ENERGY }),
    growthState({ growth: 40, energy: 80, focusCompleted: 2 }),
  );
  assert.ok(celebration, "应由 growthMoments 产出阶段升级庆祝");
  assert.equal(celebration.kind, "stage_up");
  assert.equal(celebration.stage, "leaf", "构造的升级应落在 leaf");
  assert.equal(celebration.title, growthUiLines.stages.leaf, "标题来自 growthUiLines.stages");
  assert.equal(celebration.body, celebrationUiLines.stageUpBodies.leaf, "正文来自 celebrationUiLines.stageUpBodies");

  const html = render(React.createElement(Celebration, { celebration, reducedMotion: false, onDone: noop }));

  // live region：role="status" 必须唯一，并且只包住公告文本。
  const statuses = tagsWithRole(html, "status");
  assert.equal(statuses.length, 1, "role=\"status\" 只应出现一次");
  assert.equal(statuses[0].attrs["aria-live"], "polite", "status 应是 polite live region");
  assert.equal(statuses[0].attrs["aria-atomic"], "true", "status 应整体播报（aria-atomic）");
  assert.ok(html.includes(`<p class="celebration-title">${celebration.title}</p>`), "标题节点来自 view");
  assert.ok(html.includes(`<p class="celebration-body">${celebration.body}</p>`), "正文节点来自 view");

  // 关闭按钮必须排在 live region 之后（status 内不能有交互控件）。
  const buttons = buttonElements(html);
  assert.equal(buttons.length, 1, "应只有一个关闭按钮");
  assert.equal(buttons[0].label, celebrationUiLines.close, "关闭按钮文案来自 celebrationUiLines.close");
  assert.equal(buttons[0].attrs.class, "celebration-close", "关闭按钮类名");
  assert.ok(statuses[0].index < buttons[0].index, "按钮必须出现在 live region 之后的字符串里");
  assert.ok(html.indexOf("celebration-status") < buttons[0].index, "live region 必须完整位于按钮之前");
  assert.ok(html.indexOf("celebration-actions") > html.indexOf("celebration-status"), "操作区在 live region 之后");

  // 庆祝不是对话框：不抢焦点、不加 aria-modal。
  assert.equal(tagsWithRole(html, "dialog").length, 0, "庆祝不是 dialog");
  assert.equal(html.includes("aria-modal"), false, "庆祝不应有 aria-modal");

  // 非 reducedMotion 输出彩屑（结构锁定，不改样式）。
  assert.ok(html.includes("celebration-confetti"), "默认应渲染彩屑层");
  assert.equal(countOf(html, "<i>"), 6, "彩屑应有 6 个粒子");
});

/** Celebration：first_focus 与 reducedMotion 变体。 */
test("Celebration SSR：first_focus 保留 status 语义，reducedMotion 关闭彩屑", async t => {
  const module = await loadComponent(t, "Celebration.tsx");
  if (module === null) return;
  const { default: Celebration } = module;

  const celebration = celebrationForFirstFocus(
    growthState({ growth: 10, energy: INITIAL_ENERGY, focusCompleted: 0 }),
    growthState({ growth: 40, energy: 80, focusCompleted: 1 }),
  );
  assert.ok(celebration, "首个专注应产出庆祝");
  assert.equal(celebration.kind, "first_focus", "庆祝类型");
  assert.equal(celebration.body, celebrationUiLines.firstFocus, "正文来自 celebrationUiLines.firstFocus");
  assert.equal(celebration.title, growthUiLines.stages[celebration.stage], "标题来自 growthUiLines.stages");

  const html = render(React.createElement(Celebration, { celebration, reducedMotion: true, onDone: noop }));
  const statuses = tagsWithRole(html, "status");
  assert.equal(statuses.length, 1, "first_focus 的 role=\"status\" 也只应出现一次");
  assert.ok(html.includes(`<p class="celebration-title">${celebration.title}</p>`), "标题节点");
  assert.ok(html.includes(`<p class="celebration-body">${celebration.body}</p>`), "正文节点");

  const buttons = buttonElements(html);
  assert.equal(buttons.length, 1, "一个关闭按钮");
  assert.equal(buttons[0].label, celebrationUiLines.close);
  assert.ok(statuses[0].index < buttons[0].index, "按钮仍在 live region 之后");

  // reducedMotion：无彩屑、带 is-reduced-motion 类。
  assert.equal(html.includes("celebration-confetti"), false, "reducedMotion 下不应渲染彩屑层");
  assert.equal(html.includes("is-reduced-motion"), true, "reducedMotion 应体现在类名上");
  assert.equal(tagsWithRole(html, "dialog").length, 0, "first_focus 也不是 dialog");
});

/**
 * GrowthStatsCard：正常与低精力两档。
 * 精力进度条（role/aria-valuetext）与三组计数文案是统计页的关键语义。
 */
test("GrowthStatsCard SSR：正常与低精力两档都保留精力进度条与计数文案", async t => {
  const module = await loadComponent(t, "GrowthStatsCard.tsx");
  if (module === null) return;
  const { default: GrowthStatsCard } = module;

  const baseState = growthState({ growth: 40, energy: 80, focusCompleted: 2, breakCompleted: 1 });
  const cases = [
    { name: "正常", stats: growthStats(baseState) },
    { name: "低精力", stats: growthStats({ ...baseState, energy: 0 }) },
  ];

  for (const { name, stats } of cases) {
    const html = render(React.createElement(GrowthStatsCard, { stats }));
    // 阶段名不是本卡拼的：它就是 growthStats 从 growthUiLines.stages 取的值。
    assert.ok(
      Object.values(growthUiLines.stages).includes(stats.stageLabel),
      `${name}：阶段名必须来自 growthUiLines.stages`,
    );

    // 精力进度条。
    const bars = progressbars(html);
    assert.equal(bars.length, 1, `${name}：应有一个精力进度条`);
    const energyText = `${Math.round(stats.energy)} / ${MAX_ENERGY}`;
    assert.equal(bars[0]["aria-label"], stats.labels.energy, `${name}：进度条标签来自 stats.labels.energy`);
    assert.equal(bars[0]["aria-valuetext"], energyText, `${name}：aria-valuetext 形如「能量 / 上限」`);
    assert.equal(bars[0]["aria-valuenow"], String(Math.round(stats.energy)), `${name}：aria-valuenow`);
    assert.equal(bars[0]["aria-valuemin"], String(MIN_ENERGY), `${name}：aria-valuemin`);
    assert.equal(bars[0]["aria-valuemax"], String(MAX_ENERGY), `${name}：aria-valuemax`);

    // 三组计数：数字 + 登记标签（专注/休息复用 reminderActionLines，成长用 stats.labels.growth）。
    const counts = [...html.matchAll(/<span class="growth-stats-count"><strong>(\d+)<\/strong><small>([^<]*)<\/small><\/span>/g)];
    assert.deepEqual(
      counts.map(match => [Number(match[1]), match[2]]),
      [
        [stats.focusCount, reminderActionLines.focus],
        [stats.breakCount, reminderActionLines.rest],
        [stats.growth, stats.labels.growth],
      ],
      `${name}：计数文案必须与 stats 一致`,
    );

    // 标题 / 阶段 / 说明。
    assert.ok(html.includes(`>${growthUiLines.title}</h3>`), `${name}：标题来自 growthUiLines.title`);
    assert.ok(html.includes(`>${growthUiLines.subtitle}</p>`), `${name}：副标题来自 growthUiLines.subtitle`);
    assert.ok(html.includes(`<span class="growth-stats-stage">${stats.stageLabel}</span>`), `${name}：阶段名节点`);
    assert.ok(html.includes(`<p class="growth-stats-note">${stats.stageNote}</p>`), `${name}：阶段说明节点`);

    // 低精力时明确提示休息；data-needs-rest 跟随 stats.needsRest。
    assert.equal(html.includes(`data-needs-rest="${stats.needsRest}"`), true, `${name}：data-needs-rest 跟随 needsRest`);
    assert.ok(
      html.includes(`<p class="growth-stats-gentle">${stats.needsRest ? growthUiLines.energyLow : growthUiLines.energyFull}</p>`),
      `${name}：温和提示应为对应的登记文案`,
    );
  }

  // 防御性钳制：组件自身也必须把越界/损坏的能量收回范围（不依赖 growthStats 的清洗）。
  const normalStats = growthStats(baseState);
  const overRange = render(React.createElement(GrowthStatsCard, { stats: { ...normalStats, energy: 250 } }));
  assert.equal(progressbars(overRange)[0]["aria-valuetext"], `${MAX_ENERGY} / ${MAX_ENERGY}`, "越界能量应贴到上限");
  const damaged = render(React.createElement(GrowthStatsCard, { stats: { ...normalStats, energy: Number.NaN } }));
  assert.equal(progressbars(damaged)[0]["aria-valuetext"], `${MIN_ENERGY} / ${MAX_ENERGY}`, "NaN 能量应退回下限");
  assert.equal(damaged.includes("NaN"), false, "渲染结果不应出现 NaN");
});

/**
 * AboutCard：没有 Tauri 运行时，getVersion() 会 reject，组件必须回退占位符且不抛。
 * SSR 不执行 effect，所以渲染期永远是占位符；这里同时锁住「只读卡片」结构。
 */
test("AboutCard SSR：版本回退占位符、渲染不抛且保持只读", async t => {
  const module = await loadComponent(t, "AboutCard.tsx");
  if (module === null) return;
  const { default: AboutCard } = module;

  const html = render(React.createElement(AboutCard));
  assert.ok(html.includes(`<h3>${aboutUiLines.title}</h3>`), "标题来自 aboutUiLines.title");

  // 版本行：SSR 拿不到版本号，必须回退 unknownVersion 占位符。
  const placeholder = aboutUiLines.versionLabel(aboutUiLines.unknownVersion);
  assert.ok(html.includes(`<p class="about-version">${placeholder}</p>`), "版本行应回退占位符");
  assert.ok(html.includes(aboutUiLines.unknownVersion), "占位符应来自 aboutUiLines.unknownVersion");
  assert.doesNotMatch(html, /\d+\.\d+\.\d+/, "无 Tauri 环境不应凭空出现版本数字");

  // 本地优先说明逐条来自登记表。
  assert.equal(countOf(html, "<li>"), aboutUiLines.localFirst.length, "本地优先说明条数");
  for (const line of aboutUiLines.localFirst) assert.ok(html.includes(line), `应渲染本地优先说明：${line}`);

  // 更新入口：纯文本地址，不联网、不是链接。
  assert.ok(html.includes(aboutUiLines.updateNote), "更新说明来自登记表");
  assert.ok(html.includes(aboutUiLines.releaseLabel), "发布页标签来自登记表");
  assert.ok(html.includes(aboutUiLines.releaseAddress), "发布页地址来自登记表");
  assert.ok(html.includes(aboutUiLines.releaseHint), "发布页提示来自登记表");
  assert.equal(html.includes("<a "), false, "关于卡不应有链接元素");
  assert.equal(html.includes("href="), false, "关于卡不应有 href");
  assert.equal(html.includes("<button"), false, "关于卡不应有按钮");

  // 证明「必须回退」的场景真实存在：本机 Node 没有 Tauri 运行时，getVersion 会 reject。
  const { getVersion } = await import("@tauri-apps/api/app");
  await assert.rejects(
    getVersion(),
    error => error instanceof Error,
    "无 Tauri 运行时时 getVersion() 必须 reject（组件因此只能回退占位符）",
  );
});
