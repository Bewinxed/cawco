// node measure/mem.mjs <chromium|webkit> <url> <n> [--phone]
// The harness of assets/67763f31 (measure.mjs) and assets/dd8d34af (probe.mjs), pointed at the one page: it waits
// until the page says each of its <n> options drew (`__sized`), lets it settle, then reads the renderer processes'
// PSS from /proc (and, in Chromium, the page's JS heap after a collection).

import { readdirSync, readFileSync } from "node:fs";
import { chromium, devices, webkit } from "playwright-core";

const [kind, url, nArg, ...rest] = process.argv.slice(2);
const n = Number(nArg);
const PID = /^\d+$/u;
const PSS = /^Pss:\s+(\d+)/mu;
const WEBKIT_PROCESS = /W(?:PE|ebKit)WebProcess/u;
const RENDERER = /--type=renderer/u;
const phone = rest.includes("--phone");
const kids = (pid) => {
  const out = [];
  for (const p of readdirSync("/proc")) {
    if (!PID.test(p)) {
      continue;
    }
    try {
      const st = readFileSync(`/proc/${p}/stat`, "utf8");
      const ppid = Number(st.slice(st.lastIndexOf(")") + 2).split(" ")[1]);
      if (ppid === pid) {
        out.push(Number(p));
      }
    } catch {
      // A process that ended as it was read.
    }
  }
  return out;
};
const tree = (pid) => {
  const all = [];
  const q = [pid];
  while (q.length) {
    const p = q.pop();
    for (const k of kids(p)) {
      all.push(k);
      q.push(k);
    }
  }
  return all;
};
const pss = (pid) => {
  try {
    const t = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
    return Number(t.match(PSS)[1]) * 1024;
  } catch {
    return 0;
  }
};
const cmd = (pid) => {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/gu, " ");
  } catch {
    return "";
  }
};
const browser = await (kind === "webkit" ? webkit : chromium).launch({
  headless: true,
});
const ctx = await browser.newContext({
  ...(phone
    ? { ...devices["iPhone 15"] }
    : { viewport: { width: 1500, height: 1000 } }),
  ...(process.env.REDUCED ? { reducedMotion: "reduce" } : {}),
});
const page = await ctx.newPage();
const t0 = Date.now();
await page.goto(url);
const deadline = Date.now() + Number(process.env.DEADLINE_MS ?? 180_000);
let state;
while (Date.now() < deadline) {
  state = await page.evaluate(() => ({
    sized: window.__sized ?? [],
    failed: window.__failed ?? [],
    cls: window.__cls,
  }));
  if (state.sized.length + state.failed.length >= n) {
    break;
  }
  await new Promise((r) => setTimeout(r, 200));
}
const drawnMs = Date.now() - t0;
await new Promise((r) => setTimeout(r, 3000));
let heap = null;
if (kind === "chromium") {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  heap = (await cdp.send("Runtime.getHeapUsage")).usedSize;
}
await new Promise((r) => setTimeout(r, 1000));
const procs = tree(process.pid).map((p) => ({ p, c: cmd(p), m: pss(p) }));
const renderer = procs.filter((x) =>
  kind === "webkit" ? WEBKIT_PROCESS.test(x.c) : RENDERER.test(x.c)
);
const elements = await page.evaluate(
  () =>
    document.querySelectorAll("*").length +
    [...document.querySelectorAll("*")].reduce(
      (a, el) =>
        a + (el.shadowRoot ? el.shadowRoot.querySelectorAll("*").length : 0),
      0
    )
);
console.log(
  JSON.stringify({
    kind,
    phone,
    n,
    drawn: state.sized.length,
    failed: state.failed.slice(0, 3),
    cls: state.cls,
    drawnMs,
    elements,
    rendererMB: Math.round(renderer.reduce((a, x) => a + x.m, 0) / 1_048_576),
    renderers: renderer.length,
    jsHeapMB: heap && Math.round(heap / 1_048_576),
  })
);
await browser.close();
