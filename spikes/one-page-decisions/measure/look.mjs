// node measure/look.mjs <url> [chromium|webkit] [width] : console, errors, and what stands on the page
import { chromium, webkit } from "playwright-core";

const [url, kind = "chromium", width = "1440"] = process.argv.slice(2);
const browser = await (kind === "webkit" ? webkit : chromium).launch({
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: Number(width), height: 1000 },
});
page.on("console", (m) =>
  console.log("console", m.type(), m.text().slice(0, 300))
);
page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 500)));
page.on("requestfailed", (r) =>
  console.log("failed", r.url().slice(0, 120), r.failure()?.errorText)
);
page.on("response", (r) => {
  if (r.status() >= 400) {
    console.log("status", r.status(), r.url().slice(0, 120));
  }
});
await page.goto(url);
await page
  .waitForFunction(
    () => (window.__sized?.length ?? 0) + (window.__failed?.length ?? 0) > 0,
    null,
    { timeout: 30_000 }
  )
  .catch(() => console.log("never sized"));
console.log(
  JSON.stringify(
    await page.evaluate(() => {
      const host = document.querySelector("cawco-decisions");
      const root = host?.shadowRoot;
      const box = (el) => {
        if (!el) {
          return null;
        }
        const r = el.getBoundingClientRect();
        return [
          Math.round(r.x),
          Math.round(r.y),
          Math.round(r.width),
          Math.round(r.height),
        ];
      };
      return {
        sized: window.__sized?.length,
        failed: window.__failed,
        cls: window.__cls,
        shifts: window.__shifts,
        shadowText: root?.textContent?.slice(0, 300),
        slots: [...(root?.querySelectorAll("slot") ?? [])].map((s) => [
          s.name,
          s.assignedElements().length,
          box(s.parentElement),
        ]),
        lives: [...document.querySelectorAll("[data-cawco-live]")].map((el) => [
          el.dataset.cawcoLive,
          box(el),
          el.textContent.slice(0, 60),
        ]),
        hostBox: box(host),
      };
    }),
    null,
    1
  )
);
await browser.close();
