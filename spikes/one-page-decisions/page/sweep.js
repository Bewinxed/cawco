/**
 * Every states file's stories mounted into one page, one after another, each
 * in an option's containment (its own boundary, `contain: layout paint`, its
 * portals aimed into it), with what each one does to the page it shares
 * written down as it mounts:
 *
 * - a listener on the window, the document, `html` or `body`;
 * - an attribute or style it writes on `html` or `body` (a scroll lock, a
 *   theme class, a token on the root);
 * - a node it puts in the body or the head (a portal that escaped its
 *   option, a sheet);
 * - focus it takes;
 * - `matchMedia` and the viewport's size, read by its script;
 * - what it throws.
 *
 * Once all stand: each story's elements a rule gated on the viewport's
 * width or height matches, or sized in viewport units, or fixed to the
 * viewport; and each story whose words changed after it mounted, which is
 * another story's mocks writing the stores it reads.
 *
 * `window.__sweep` is what measure/sweep.mjs reads.
 */
import { readWithin } from "../../../packages/core/src/bounded";
import "../../../apps/dashboard/src/app.css";
import { mount, tick } from "svelte";
import Live from "./Live.svelte";
import { storiesOf } from "./story";

const blank = () => ({
  heard: [],
  root: [],
  nodes: [],
  focus: [],
  media: [],
  viewport: [],
  threw: [],
});
let now = blank();
const swept = [];
const roots = new Map();
const words = new Map();
// ---- What a story does to the page, heard as it does it ------------------
const named = (target) => {
  if (target === window) {
    return "window";
  }
  if (target === document) {
    return "document";
  }
  if (target === document.documentElement) {
    return "html";
  }
  return target === document.body ? "body" : null;
};
const { addEventListener } = EventTarget.prototype;
EventTarget.prototype.addEventListener = function (type, ...rest) {
  const where = named(this);
  if (where) {
    now.heard.push(`${where}:${type}`);
  }
  return Reflect.apply(addEventListener, this, [type, ...rest]);
};
const { matchMedia } = window;
window.matchMedia = (query) => {
  now.media.push(query);
  return matchMedia.call(window, query);
};
for (const name of ["innerWidth", "innerHeight"]) {
  const own =
    Object.getOwnPropertyDescriptor(window, name) ??
    Object.getOwnPropertyDescriptor(Window.prototype, name);
  if (own?.get) {
    const read = own.get;
    Object.defineProperty(window, name, {
      configurable: true,
      get() {
        now.viewport.push(name);
        return read.call(window);
      },
    });
  }
}
const SWEEP = "data-sweep-story";
new MutationObserver((records) => {
  for (const record of records) {
    const at = record.target === document.documentElement ? "html" : "body";
    if (record.type === "attributes") {
      now.root.push(
        `${at}[${record.attributeName}]=${record.target.getAttribute(record.attributeName ?? "")?.slice(0, 80)}`
      );
    }
    for (const node of record.addedNodes) {
      if (node instanceof Element && !node.hasAttribute(SWEEP)) {
        now.nodes.push(
          `${record.target === document.head ? "head" : at}>${node.localName}${node.getAttribute("data-slot") ? `[${node.getAttribute("data-slot")}]` : ""}`
        );
      }
    }
  }
}).observe(document.documentElement, { attributes: true });
new MutationObserver((records) => {
  for (const record of records) {
    if (record.type === "attributes") {
      now.root.push(
        `body[${record.attributeName}]=${document.body.getAttribute(record.attributeName ?? "")?.slice(0, 80)}`
      );
    }
    for (const node of record.addedNodes) {
      if (node instanceof Element && !node.hasAttribute(SWEEP)) {
        now.nodes.push(`body>${node.localName}`);
      }
    }
  }
}).observe(document.body, { attributes: true, childList: true });
new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof Element) {
        now.nodes.push(`head>${node.localName}`);
      }
    }
  }
}).observe(document.head, { childList: true });
addEventListener.call(window, "error", (event) => {
  now.threw.push(String(event.message).slice(0, 200));
});
addEventListener.call(window, "unhandledrejection", (event) => {
  now.threw.push(String(event.reason).slice(0, 200));
});
// ---- Mounting, one story after another -----------------------------------
const frames = (count) =>
  new Promise((done) => {
    const step = (left) =>
      left === 0 ? done() : requestAnimationFrame(() => step(left - 1));
    step(count);
  });
/** `read`, or "late" once `ms` pass without its answer (core bounded.ts `readWithin`). */
const within = async (read, ms) => {
  const bounded = await readWithin(ms, read);
  return bounded.kind === "answered" ? bounded.value : "late";
};
const files = import.meta.glob("/src/**/*.stories.ts");
const list = document.getElementById("page") ?? document.body;
let at = 0;
for (const [path, load] of Object.entries(files).sort()) {
  let file;
  try {
    file = await load();
  } catch (error) {
    swept.push({
      ...blank(),
      key: path,
      threw: [`load: ${String(error).slice(0, 200)}`],
      after: [],
      elements: 0,
      fixed: 0,
      viewportRules: [],
      viewportUnits: [],
      width: null,
    });
    continue;
  }
  for (const story of storiesOf(file)) {
    const key = `${path.replace("/src/lib/", "")}:${story.name}`;
    now = blank();
    const before = document.activeElement;
    const box = document.createElement("section");
    box.setAttribute(SWEEP, key);
    box.style.cssText =
      "contain: layout paint; position: relative; display: block; margin: 8px 0";
    const portal = document.createElement("div");
    portal.id = `sweep-portal-${at}`;
    const target = document.createElement("div");
    box.append(target, portal);
    list.append(box);
    try {
      if ((await within(() => story.beforeEach(), 5000)) === "late") {
        now.threw.push("beforeEach still running after 5 s");
      }
      mount(Live, {
        target,
        props: {
          layers: story.layers,
          portal: `#${portal.id}`,
          onfault: (error) => now.threw.push(String(error).slice(0, 200)),
        },
      });
      await tick();
      await frames(2);
    } catch (error) {
      now.threw.push(String(error).slice(0, 200));
    }
    if (
      document.activeElement !== before &&
      document.activeElement !== document.body
    ) {
      now.focus.push(
        `${document.activeElement?.localName}${document.activeElement?.getAttribute("data-slot") ? `[${document.activeElement.getAttribute("data-slot")}]` : ""}`
      );
    }
    roots.set(key, box);
    words.set(key, box.textContent ?? "");
    swept.push({
      ...now,
      key,
      after: [],
      elements: box.querySelectorAll("*").length,
      fixed: 0,
      viewportRules: [],
      viewportUnits: [],
      width: story.parameters.viewport ?? null,
    });
    at += 1;
  }
}
// ---- Once all stand ------------------------------------------------------
await frames(10);
const byKey = new Map(swept.map((one) => [one.key, one]));
const storyOf = (el) =>
  byKey.get(el.closest(`[${SWEEP}]`)?.getAttribute(SWEEP) ?? "");
for (const [key, box] of roots) {
  const was = words.get(key) ?? "";
  const is = box.textContent ?? "";
  if (is !== was) {
    let from = 0;
    while (from < was.length && was[from] === is[from]) {
      from += 1;
    }
    byKey
      .get(key)
      ?.after.push(
        `${JSON.stringify(was.slice(Math.max(0, from - 20), from + 40))} became ${JSON.stringify(is.slice(Math.max(0, from - 20), from + 40))}`
      );
  }
}
const VIEWPORT_FEATURE =
  /\b(?:min-|max-)?(?:width|height|aspect-ratio)\b|[<>]=?\s*\d/u;
const VIEWPORT_UNIT = /\d(?:d|s|l)?v(?:w|h|i|b|min|max)\b/u;
const gated = [];
const walk = (rules, media) => {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      walk(
        rule.cssRules,
        VIEWPORT_FEATURE.test(rule.conditionText) ? rule.conditionText : media
      );
    } else if (rule instanceof CSSStyleRule) {
      if (media) {
        gated.push({ selector: rule.selectorText, why: `@media ${media}` });
      } else if (VIEWPORT_UNIT.test(rule.style.cssText)) {
        gated.push({ selector: rule.selectorText, why: "viewport units" });
      }
      if (rule.cssRules.length > 0) {
        walk(rule.cssRules, media);
      }
    } else if ("cssRules" in rule) {
      walk(rule.cssRules, media);
    }
  }
};
for (const sheet of document.styleSheets) {
  try {
    walk(sheet.cssRules, null);
  } catch {
    // A sheet of another origin: none here.
  }
}
for (const { selector, why } of gated) {
  let found;
  try {
    found = document.querySelectorAll(selector);
  } catch {
    continue;
  }
  for (const el of found) {
    const one = storyOf(el);
    if (!one) {
      continue;
    }
    const kept =
      why === "viewport units" ? one.viewportUnits : one.viewportRules;
    const said = why === "viewport units" ? selector : `${why} ${selector}`;
    if (kept.length < 6 && !kept.includes(said)) {
      kept.push(said);
    } else if (!kept.includes("…")) {
      kept.push("…");
    }
  }
}
for (const el of document.querySelectorAll(`[${SWEEP}] *`)) {
  if (getComputedStyle(el).position === "fixed") {
    const one = storyOf(el);
    if (one) {
      one.fixed += 1;
    }
  }
}
window.__sweep = {
  stories: swept,
  gatedRules: gated.length,
  elements: document.querySelectorAll("*").length,
};
window.__sized = [[0, performance.now()]];
