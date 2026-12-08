// node measure/picks.mjs <url> [chromium|webkit]
// The overlay's pick protection on the one page: a real press on an option's tile picks it; a press inside the
// option's live component picks nothing; a click the page's script dispatches on a tile, and a pick its script
// writes through `cawco.choose`, are refused. Reads the picks the overlay keeps (`cawco.on("picks")`).
import { chromium, webkit } from "playwright-core";

const [url, kind = "chromium"] = process.argv.slice(2);
const SAID = /pick|refus|cawco/iu;
const browser = await (kind === "webkit" ? webkit : chromium).launch({
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const said = [];
page.on("console", (m) => {
  if (SAID.test(m.text())) {
    said.push(m.text().slice(0, 200));
  }
});
page.on("pageerror", (e) => said.push(`pageerror ${String(e).slice(0, 200)}`));
page.on("framenavigated", (f) => {
  if (f === page.mainFrame()) {
    said.push(`navigated ${f.url()}`);
  }
});
await page.goto(url);
await page.waitForFunction(() => (window.__sized?.length ?? 0) > 0, null, {
  timeout: 30_000,
});
await page.evaluate(() => {
  window.__picks = [];
  window.__refused = [];
  window.cawco?.on("picks", (now) =>
    window.__picks.push(JSON.parse(JSON.stringify(now)))
  );
  window.cawco?.on("refused", (why) => window.__refused.push(why));
});
const state = async () =>
  page.evaluate(() =>
    window.__picks
      ? {
          overlay: typeof window.cawco,
          last: window.__picks.at(-1) ?? null,
          heard: window.__picks.length,
          refused: window.__refused.slice(),
          checked: [
            ...document
              .querySelector("cawco-decisions")
              .shadowRoot.querySelectorAll("[data-option]"),
          ].map(
            (el) =>
              `${el.closest("[data-cawco-choice]")?.getAttribute("data-cawco-choice")}/${el.getAttribute("data-option")}=${el.getAttribute("aria-checked") ?? el.getAttribute("data-state")}`
          ),
        }
      : { reloaded: true }
  );
const settle = () => page.waitForTimeout(700);
const steps = [];
steps.push(["loaded", await state()]);

// 1. A real press on option 2's tile in the first card (inside the cards' shadow root).
await page
  .locator("cawco-decisions")
  .locator('[data-cawco-choice="card0"] [data-option="o1"]')
  .click();
await settle();
steps.push(["real press on card0/o1's tile", await state()]);

// 2. A real press inside option 1's live component (a row of the Sidebar), in the light DOM.
await page
  .locator(
    '[data-cawco-live="sidebar-0:Desk"] a, [data-cawco-live="sidebar-0:Desk"] button'
  )
  .first()
  .click({ force: true });
await settle();
steps.push(["real press inside card0/o0's live Sidebar", await state()]);

// 3. The page's script clicks option 1's tile (a synthetic click, reaching into the open shadow root).
await page.evaluate(() => {
  document
    .querySelector("cawco-decisions")
    .shadowRoot.querySelector('[data-cawco-choice="card0"] [data-option="o0"]')
    .click();
});
await settle();
steps.push(["script .click() on card0/o0's tile", await state()]);

// 4. The page's script dispatches a pointer press and a click with coordinates on card1's option 3.
await page.evaluate(() => {
  const tile = document
    .querySelector("cawco-decisions")
    .shadowRoot.querySelector('[data-cawco-choice="card1"] [data-option="o2"]');
  const r = tile.getBoundingClientRect();
  const at = {
    bubbles: true,
    composed: true,
    clientX: r.x + 5,
    clientY: r.y + 5,
  };
  tile.dispatchEvent(new PointerEvent("pointerdown", at));
  tile.dispatchEvent(new PointerEvent("pointerup", at));
  tile.dispatchEvent(new MouseEvent("click", at));
});
await settle();
steps.push(["script-dispatched press on card1/o2's tile", await state()]);

// 5. The page's script writes a pick through the overlay's own API.
const wrote = await page.evaluate(() =>
  window.cawco.choose("card1", "o1").then(
    () => "resolved",
    (e) => `rejected: ${e?.message ?? e}`
  )
);
await settle();
steps.push([`script cawco.choose("card1","o1"): ${wrote}`, await state()]);

// 6. A real press on card1's option 1 tile.
await page
  .locator("cawco-decisions")
  .locator('[data-cawco-choice="card1"] [data-option="o0"]')
  .click();
await settle();
steps.push(["real press on card1/o0's tile", await state()]);

console.log(
  JSON.stringify({ kind, url, steps, said: said.slice(0, 20) }, null, 1)
);
await browser.close();
