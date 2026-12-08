// node measure/sweep.mjs <base> <out.json> : the sweep page (page/sweep.ts) in Chromium at 1440, its findings written whole to <out.json>

import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const [base, out] = process.argv.slice(2);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
page.on("framenavigated", (f) => {
  if (f === page.mainFrame()) {
    errors.push(`navigated ${f.url()}`);
  }
});
const t0 = Date.now();
await page.goto(`${base}/sweep`);
await page.waitForFunction(() => (window.__sized?.length ?? 0) > 0, null, {
  timeout: 900_000,
  polling: 1000,
});
const sweep = await page.evaluate(() => window.__sweep);
writeFileSync(
  out,
  JSON.stringify({ ms: Date.now() - t0, errors, ...sweep }, null, 1)
);
console.log(
  "stories",
  sweep.stories.length,
  "elements",
  sweep.elements,
  "gated rules",
  sweep.gatedRules,
  "ms",
  Date.now() - t0,
  "page errors",
  errors.length
);
await browser.close();
