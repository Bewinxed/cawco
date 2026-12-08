// node measure/alone.mjs <base> <sweep.json> : each story the sweep found throwing, or changed after later stories
// mounted, mounted alone in its own page: does it throw alone, and does it draw what it drew as it mounted in the
// shared page (the sweep's "was" words) or what it drew once the others stood (its "became" words)?

import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const [base, sweepFile] = process.argv.slice(2);
const sweep = JSON.parse(readFileSync(sweepFile, "utf8"));
const TIMEISH = /\d+\s?(s|m|h|d|min|sec)\b|ago|now|\d+:\d\d/u;
const timeish = (t) => TIMEISH.test(t);
const asked = sweep.stories.filter(
  (s) =>
    s.threw.some((t) => !t.startsWith("ResizeObserver")) ||
    (s.after.length && !s.after.every(timeish))
);
const browser = await chromium.launch({ headless: true });
const out = [];
for (const s of asked) {
  const [file, story] = [
    s.key.slice(0, s.key.lastIndexOf(":")),
    s.key.slice(s.key.lastIndexOf(":") + 1),
  ];
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(
    `${base}/own?f=${encodeURIComponent(file)}&story=${encodeURIComponent(story)}`
  );
  await page
    .waitForFunction(() => (window.__sized?.length ?? 0) > 0, null, {
      timeout: 20_000,
    })
    .catch(() => errors.push("never drew"));
  await page.waitForTimeout(400);
  const alone = await page.evaluate(() => ({
    text: document.getElementById("page")?.textContent ?? "",
    threw: window.__threw ?? [],
  }));
  await page.close();
  const norm = (t) => t.replace(/\s+/gu, " ");
  const [was, became] = s.after.length
    ? JSON.parse(`[${s.after[0].replace(/" became "/u, '","')}]`)
    : ["", ""];
  out.push({
    key: s.key,
    sharedThrew: s.threw
      .filter((t) => !t.startsWith("ResizeObserver"))
      .slice(0, 1),
    aloneThrew: [...alone.threw, ...errors]
      .filter((t) => !t.startsWith("ResizeObserver"))
      .slice(0, 1),
    changed: s.after.length > 0,
    aloneDrawsWas: s.after.length
      ? norm(alone.text).includes(norm(was).trim())
      : null,
    aloneDrawsBecame: s.after.length
      ? norm(alone.text).includes(norm(became).trim())
      : null,
  });
}
await browser.close();
writeFileSync(
  sweepFile.replace(/\.json$/u, "-alone.json"),
  JSON.stringify(out, null, 1)
);
const sum = {
  asked: out.length,
  threwShared: out.filter((o) => o.sharedThrew.length).length,
  threwAlone: out.filter((o) => o.sharedThrew.length && o.aloneThrew.length)
    .length,
  changed: out.filter((o) => o.changed).length,
  changedAloneMatchesWas: out.filter(
    (o) => o.changed && o.aloneDrawsWas && !o.aloneDrawsBecame
  ).length,
};
console.log(JSON.stringify(sum));
