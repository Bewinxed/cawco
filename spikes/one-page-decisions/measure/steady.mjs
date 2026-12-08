// node measure/steady.mjs <url> [chromium|webkit] [--phone] : no shift as the page loads, in an engine with no Layout
// Instability API (WebKit): every element's box (the cards' shadow root's too) read in the first frame the page draws
// with its options, and again 3 s later; each element that moved, those inside an animation running then (an
// entrance) counted apart.
import { chromium, devices, webkit } from "playwright-core";

const [url, kind = "webkit", ...rest] = process.argv.slice(2);
const browser = await (kind === "webkit" ? webkit : chromium).launch({
  headless: true,
});
const ctx = await browser.newContext(
  rest.includes("--phone")
    ? { ...devices["iPhone 15"] }
    : { viewport: { width: 1440, height: 1000 } }
);
const page = await ctx.newPage();
await page.addInitScript(() => {
  const boxes = () => {
    const all = [...document.querySelectorAll("*")];
    for (const el of [...all]) {
      if (el.shadowRoot) {
        all.push(...el.shadowRoot.querySelectorAll("*"));
      }
    }
    const animated = (el) => {
      for (let at = el; at; at = at.parentElement ?? at.getRootNode().host) {
        if (at.getAnimations?.().length) {
          return true;
        }
      }
      return false;
    };
    return all.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        el,
        animated: animated(el),
        box: `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`,
      };
    });
  };
  const wait = () => {
    if ((window.__sized?.length ?? 0) > 0) {
      window.__first = boxes();
    } else {
      requestAnimationFrame(wait);
    }
  };
  requestAnimationFrame(wait);
  window.__boxes = boxes;
});
await page.goto(url);
await page.waitForFunction(() => !!window.__first, null, { timeout: 60_000 });
await page.waitForTimeout(3000);
const moved = await page.evaluate(() => {
  const now = new Map(window.__boxes().map((one) => [one.el, one.box]));
  const out = [];
  let animating = 0;
  for (const { el, box, animated } of window.__first) {
    const later = now.get(el);
    if (later && later !== box && animated) {
      animating += 1;
    }
    if (later && later !== box && !animated) {
      out.push(
        `${el.localName}[${el.getAttribute("data-slot") ?? ""}] ${box} -> ${later}`
      );
    }
  }
  return {
    elements: window.__first.length,
    movedByTheirOwnAnimation: animating,
    moved: out.length,
    first: out.slice(0, 8),
  };
});
console.log(JSON.stringify({ kind, url, ...moved }));
await browser.close();
