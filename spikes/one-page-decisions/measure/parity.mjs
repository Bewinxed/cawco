// node measure/parity.mjs <base> <key> <slot> <own width> [chromium|webkit] [one-page query]
// Every element of story <key> in the one page (its option <slot>, the page at 1440) against the same story
// in its own page at <own width>: each computed property that differs, by property, with the elements it differs on;
// and each element's box size (relative to the story's root) that differs.
import { chromium, webkit } from "playwright-core";

const [base, key, slot, ownWidth, kind = "chromium", extra = ""] =
  process.argv.slice(2);
const browser = await (kind === "webkit" ? webkit : chromium).launch({
  headless: true,
});

const read = async (url, width, rootSelector) => {
  const page = await browser.newPage({
    viewport: { width, height: 1000 },
    colorScheme: process.env.SCHEME ?? "light",
  });
  await page.goto(url);
  await page.waitForFunction(() => (window.__sized?.length ?? 0) > 0, null, {
    timeout: 30_000,
  });
  await page.waitForTimeout(800);
  const out = await page.evaluate((selector) => {
    const root = document.querySelector(selector);
    if (!root) {
      return null;
    }
    const all = [root, ...root.querySelectorAll("*")].filter(
      (el) => !el.closest("[data-cawco-portal]")
    );
    const top = root.getBoundingClientRect();
    const pathOf = (el) => {
      const parts = [];
      for (
        let at = el;
        at && at !== root.parentElement;
        at = at.parentElement
      ) {
        parts.unshift(
          `${at.localName}${at.dataset.slot ? `[${at.dataset.slot}]` : ""}`
        );
      }
      return parts.slice(-3).join(">");
    };
    return all.map((el) => {
      const style = getComputedStyle(el);
      const props = {};
      for (const name of style) {
        props[name] = style.getPropertyValue(name);
      }
      const r = el.getBoundingClientRect();
      return {
        path: pathOf(el),
        props,
        box: [r.x - top.x, r.y - top.y, r.width, r.height].map(
          (length) => Math.round(length * 100) / 100
        ),
      };
    });
  }, rootSelector);
  await page.close();
  return out;
};

const one = await read(
  `${base}/${extra ? `?${extra}` : ""}`,
  1440,
  `[data-cawco-live="${slot}"] > :first-child`
);
const own = await read(
  `${base}/own?s=${key}`,
  Number(ownWidth),
  "#page > :first-child"
);
await browser.close();
if (!(one && own)) {
  console.log(
    JSON.stringify({ error: "story root not found", one: !!one, own: !!own })
  );
  process.exit(1);
}
const byProp = {};
const boxes = [];
const n = Math.min(one.length, own.length);
for (const [i, a] of one.slice(0, n).entries()) {
  const b = own[i];
  for (const prop of new Set([
    ...Object.keys(a.props),
    ...Object.keys(b.props),
  ])) {
    // CawCo's own capture of the page's tokens (README, "Inheritance through a slot") is no property of the story's.
    if (prop.startsWith("--cawco-page-")) {
      continue;
    }
    // A custom property that computes to the guaranteed-invalid value reads "" where it is named and nothing where it is not: the same value.
    const value = (props) =>
      prop.startsWith("--") && props[prop] === "" ? undefined : props[prop];
    if (value(a.props) !== value(b.props)) {
      byProp[prop] ??= [];
      byProp[prop].push({
        el: i,
        path: b.path,
        onePage: a.props[prop],
        own: b.props[prop],
      });
    }
  }
  // A box with no size (display: none or contents) stands at the viewport's corner in either page: no difference of the story's.
  if (
    a.box.join() !== b.box.join() &&
    (a.box[2] || a.box[3] || b.box[2] || b.box[3])
  ) {
    boxes.push({ el: i, path: b.path, onePage: a.box, own: b.box });
  }
}
console.log(
  JSON.stringify(
    {
      kind,
      key,
      elements: { onePage: one.length, own: own.length },
      sameStructure:
        one.length === own.length &&
        one.every((e, i) => e.path === own[i].path),
      propertiesCompared: Object.keys(one[0].props).length,
      differingProperties: Object.fromEntries(
        Object.entries(byProp).map(([p, list]) => [
          p,
          { elements: list.length, first: list.slice(0, 3) },
        ])
      ),
      boxesDiffer: boxes.length,
      firstBoxes: boxes.slice(0, 5),
      boxesByPath: Object.fromEntries(
        [...new Set(boxes.map((entry) => entry.path))].map((moved) => [
          moved,
          boxes.filter((entry) => entry.path === moved).length,
        ])
      ),
    },
    null,
    1
  )
);
