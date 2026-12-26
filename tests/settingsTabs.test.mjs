import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * WAI-ARIA tabs keyboard model for the settings navigation.
 *
 * The settings window keeps its existing look and click behaviour, so these
 * checks are static and offline: they pin the tab/tabpanel wiring, the roving
 * tabIndex and the arrow/Home/End handler inside `src/SettingsPanel.tsx`.
 * No browser, no Tauri, no network and no new dependency is involved.
 */
const PANEL_PATH = new URL("../src/SettingsPanel.tsx", import.meta.url);
const CSS_PATH = new URL("../src/SettingsPanel.css", import.meta.url);
const PACKAGE_PATH = new URL("../package.json", import.meta.url);

const source = readFileSync(PANEL_PATH, "utf8").replace(/\r\n/g, "\n");
const css = readFileSync(CSS_PATH, "utf8");

/** The `tabs` table stays the one source of the eight existing labels. */
function tabsDeclaration(text) {
  const match = text.match(/const tabs = \[(.+?)\] as const;/s);
  assert.ok(match, "SettingsPanel.tsx must keep the `tabs` declaration");
  const entries = [...match[1].matchAll(/\{ id: "([^"]+)", label: "([^"]+)", icon: "([^"]+)" \}/g)].map(item => ({
    id: item[1],
    label: item[2],
    icon: item[3],
  }));
  assert.ok(entries.length > 0, "the `tabs` declaration must list at least one tab");
  return entries;
}

const tabEntries = tabsDeclaration(source);

/** The rendered `<nav role="tablist">` element, from its opening tag to `</nav>`. */
function navElement(text) {
  const start = text.indexOf('<nav className="settings-nav"');
  assert.ok(start >= 0, "SettingsPanel.tsx must keep the settings nav");
  const end = text.indexOf("</nav>", start);
  assert.ok(end > start, "the settings nav must be closed with </nav>");
  return text.slice(start, end + "</nav>".length);
}

const nav = navElement(source);

/** The `onTabKeyDown` handler body. */
function keyDownHandler(text) {
  const start = text.indexOf("function onTabKeyDown");
  assert.ok(start >= 0, "SettingsPanel.tsx must define onTabKeyDown");
  const end = text.indexOf("\n  }", start);
  assert.ok(end > start, "onTabKeyDown must be a complete function body");
  return text.slice(start, end);
}

const handler = keyDownHandler(source);

/** The opening tag of the single tabpanel element. */
function tabPanelTag(text) {
  const match = text.match(/<div[^>]*\brole="tabpanel"[^>]*>/);
  assert.ok(match, "SettingsPanel.tsx must keep the tabpanel element");
  return match[0];
}

const panel = tabPanelTag(source);

test("the nav is a tablist that keeps its aria-label and one tab per category", () => {
  assert.ok(nav.includes('<nav className="settings-nav"'), "the tablist stays the existing <nav>");
  assert.ok(nav.includes('role="tablist"'), "the nav must expose role=tablist");
  assert.ok(nav.includes('aria-label="设置分类"'), "the tablist must keep its accessible name");
  assert.equal(
    (nav.match(/role="tab"/g) ?? []).length,
    1,
    "the single tab render template must carry role=tab",
  );
  // One template renders all eight entries, so the nav keeps exactly one button per table row at runtime.
  assert.equal((nav.match(/<button/g) ?? []).length, 1, "the tablist must keep one rendered button template");
  assert.ok(
    nav.includes("tabs.map((item, index) => <button"),
    "the button template must render one tab per entry of the tabs table",
  );
  assert.ok(nav.includes('<span aria-hidden="true">{item.icon}</span>'), "the decorative icon must stay hidden from assistive tech");
  assert.ok(nav.includes("{item.label}"), "the tab label must still come from the tabs table");
});

test("each tab has a stable useId-derived id and the tabpanel is labelled by the current tab", () => {
  assert.ok(source.includes("const tabsId = useId();"), "a useId prefix must be allocated for the tab row");
  assert.ok(source.includes("const contentId = useId();"), "the aria-controls target must stay a stable id");

  assert.ok(nav.includes("id={`${tabsId}-${item.id}`}"), "each tab id must be derived from the tab's own id");
  assert.equal(nav.includes("${tabsId}-${index}"), false, "tab ids must not depend on the render index");
  assert.ok(nav.includes("aria-controls={contentId}"), "each tab must keep pointing at the content area");

  assert.ok(panel.includes('className="settings-content"'), "the content area must stay the same element");
  assert.ok(panel.includes("id={contentId}"), "the tabpanel must keep the aria-controls target id");
  assert.ok(panel.includes("role=\"tabpanel\""), "the content area must keep role=tabpanel");
  assert.ok(
    panel.includes("aria-labelledby={`${tabsId}-${tab}`}"),
    "the tabpanel must be labelled by the currently selected tab",
  );
});

test("roving tabIndex keeps exactly the selected tab in the Tab order", () => {
  assert.ok(nav.includes("tabIndex={tab === item.id ? 0 : -1}"), "the selected tab is tabIndex 0, the rest -1");
  assert.equal((nav.match(/tabIndex=/g) ?? []).length, 1, "the roving tabIndex must be declared once, on the tab render");
  assert.equal(nav.match(/tabindex=/g), null, "DOM attribute casing must stay React's tabIndex");
});

test("arrow, Home and End keys move the selection, wrap around, prevent scrolling and move focus", () => {
  assert.ok(nav.includes("onKeyDown={onTabKeyDown}"), "the tablist must own the keydown handler");
  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"]) {
    assert.ok(handler.includes(`"${key}"`), `missing ${key} handling`);
  }
  // Right/Down go to the next tab with wrap-around, Left/Up go back with wrap-around.
  assert.ok(handler.includes("(current + 1) % tabs.length"), "ArrowRight/ArrowDown must wrap to the first tab");
  assert.ok(handler.includes("(current - 1 + tabs.length) % tabs.length"), "ArrowLeft/ArrowUp must wrap to the last tab");
  assert.ok(handler.includes('case "Home": next = 0;'), "Home must select the first tab");
  assert.ok(handler.includes('case "End": next = tabs.length - 1;'), "End must select the last tab");
  assert.ok(handler.includes("event.preventDefault()"), "handled keys must prevent the page from scrolling");
  assert.ok(handler.includes("setTab(tabs[next].id)"), "the handler must change the selected tab");
  // Focus follows the selection: refs are populated per index and focused right away.
  assert.ok(source.includes("const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);"), "focus targets must be kept in a ref array");
  assert.ok(nav.includes("ref={element => { tabRefs.current[index] = element; }}"), "the ref callback must store each tab");
  assert.ok(handler.includes("tabRefs.current[next]?.focus()"), "the new tab must receive focus immediately");
  // Enter / Space are native button behaviour; the handler must not intercept them.
  assert.equal(handler.includes('"Enter"'), false, "Enter must stay with the native button");
  assert.equal(handler.includes('"Space"'), false, "Space must stay with the native button");
});

test("mouse and native semantics are preserved alongside the keyboard model", () => {
  assert.ok(nav.includes("onClick={() => setTab(item.id)}"), "clicking a tab must still select it directly");
  assert.ok(nav.includes('type="button"'), "tabs stay native buttons so Enter/Space click them");
  assert.ok(nav.includes('aria-selected={tab === item.id}'), "the selected tab must keep aria-selected");
  assert.ok(
    nav.includes('aria-current={tab === item.id ? "page" : undefined}'),
    "aria-current=page must stay because the selected style depends on it",
  );
  assert.ok(nav.includes("key={item.id}"), "the active tab must keep selecting the same tab on re-render");
});

test("no new runtime dependency was added for the keyboard model", () => {
  const pkg = JSON.parse(readFileSync(PACKAGE_PATH, "utf8"));
  assert.deepEqual(
    Object.keys(pkg.dependencies ?? {}).sort(),
    ["@tauri-apps/api", "react", "react-dom"],
    "runtime dependencies must stay React + the Tauri API",
  );
  assert.deepEqual(
    Object.keys(pkg.devDependencies ?? {}).sort(),
    ["@tauri-apps/cli", "@types/react", "@types/react-dom", "@vitejs/plugin-react", "typescript", "vite"],
    "dev dependencies must stay the existing toolchain",
  );
  // The tab wiring only uses APIs the file already imported.
  assert.ok(source.includes('import { useEffect, useId, useState, useRef } from "react";'), "React imports must stay unchanged");
  assert.equal(source.includes("onKeyDown=\"{"), false, "no inline keyboard string handler may be introduced");
});

test("the new navigation code adds no bare Chinese copy", () => {
  const CJK_AND_PUNCTUATION = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]/;
  // The visible tab labels still come from the existing table, never from the nav markup.
  for (const entry of tabEntries) {
    assert.equal(nav.includes(entry.label), false, `the nav must not hardcode the label ${entry.label}`);
  }
  const newCode = [handler, nav.replace('aria-label="设置分类"', "")]
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  assert.equal(CJK_AND_PUNCTUATION.test(newCode), false, "new tab/keyboard code must not inline Chinese copy");
});

test("the aria-current selected style and the focus ring survive the tab wiring", () => {
  // The selected look is owned by [aria-current]; the tab model must not replace it with [aria-selected].
  assert.ok(css.includes(".settings-nav button[aria-current]"), "the selected pill must still key off aria-current");
  assert.ok(css.includes(".settings-nav button[aria-current]::before"), "the selected accent bar must still key off aria-current");
  assert.equal(css.includes(".settings-nav button[aria-selected]"), false, "the visual selected state must not move to aria-selected");
  // Keyboard focus is already visible through the shared focus-visible ring, so no CSS was needed.
  assert.ok(
    css.includes(".settings-app :is(button,input,select):focus-visible"),
    "the shared focus-visible ring must keep making the focused tab visible",
  );
});
