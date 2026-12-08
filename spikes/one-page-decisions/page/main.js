/**
 * The one page's entry. With no query it is the decision page put to the
 * owner: the Sidebar on a desk and as the phone's sheet, then three chips.
 * `?n=<count>&s=<key>` is the same page with `count` options of one story,
 * five to a card, for the memory runs. `__sized` and `__cls` are what the
 * measuring harness reads.
 */
import "../../../apps/dashboard/src/app.css";
import "../cards/elements";
import { mount, tick } from "svelte";
import Page from "./Page.svelte";
import { isKey, pageOf, storyFor } from "./shown";

window.__sized = [];
window.__failed = [];
window.__cls = 0;
window.__shifts = [];
const named = (node) =>
  node instanceof Element
    ? `${node.localName}${node.id ? `#${node.id}` : ""}[${node.getAttribute("data-slot") ?? node.className.toString().slice(0, 60)}]${node.getRootNode() instanceof ShadowRoot ? " (card)" : ""}`
    : String(node?.nodeName);
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    if (!entry.hadRecentInput) {
      window.__cls += entry.value;
      window.__shifts.push({
        at: Math.round(entry.startTime),
        value: entry.value,
        moved: (entry.sources ?? []).map(
          (source) =>
            `${named(source.node)} ${JSON.stringify(source.previousRect)} -> ${JSON.stringify(source.currentRect)}`
        ),
      });
    }
  }
}).observe({ type: "layout-shift", buffered: true });
const query = new URLSearchParams(location.search);
// `?restore=0`: the page's tokens are not given back at each option's root, to show what that contains.
if (query.get("restore") === "0") {
  document.documentElement.dataset.noRestore = "";
}
const asked = query.get("s") ?? "";
const count = Number(query.get("n") ?? 0);
const many = count > 0 && isKey(asked);
const cards = many
  ? Array.from({ length: Math.ceil(count / 5) }, (_, at) => ({
      question: `Which one ships (${at + 1})?`,
      why: "The first is today's.",
      keys: Array.from({ length: Math.min(5, count - at * 5) }, () => asked),
    }))
  : [
      {
        question:
          "When a conversation is open on a desk, where does the sidebar stand?",
        why: "Open keeps every session in reach.",
        keys: ["desk", "away"],
      },
    ];
const page = pageOf(many ? `${count} options` : "The sidebar on a desk", cards);
const keys = cards.flatMap((card) => card.keys);
// The faces the first paint sets its text in, loaded before it, as the project's own shell has them ready by its first layout (app.html).
await Promise.all(
  ["Geist Variable", "Geist Mono Variable", "Nunito Variable"].map((face) =>
    document.fonts.load(`1em "${face}"`)
  )
);
const stories = new Map();
for (const key of new Set(keys)) {
  const story = await storyFor(key);
  await story.beforeEach();
  stories.set(key, story);
}
const target = document.getElementById("page");
if (!target) {
  throw new Error("The page's shell has no #page.");
}
mount(Page, {
  target,
  props: {
    program: page.program,
    shown: page.shown.map((one) => ({
      slot: one.slot,
      width: one.width,
      layers: stories.get(one.key).layers,
    })),
  },
});
await tick();
await document.fonts.ready;
requestAnimationFrame(() => {
  const at = performance.now();
  page.shown.forEach((one, index) => {
    const live = document.querySelector(
      `[data-cawco-live="${CSS.escape(one.slot)}"]`
    );
    if (live?.querySelector("[data-live-failed]")) {
      window.__failed.push([index, live.textContent ?? ""]);
    } else {
      window.__sized.push([index, at]);
    }
  });
});
