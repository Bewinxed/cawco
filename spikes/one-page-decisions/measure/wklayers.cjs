"use strict";
// node measure/wklayers.cjs <url> <n> : WebKit phone, the one page's composited layers once its <n> options drew: count, memory, by reason
// (assets/dd8d34af harness/wklayers.cjs, pointed at the page's own document).
const c = require(
  require("node:path").join(
    require.resolve("playwright-core"),
    "../lib/coreBundle.js"
  )
);
(async () => {
  const [url, nArg = "1"] = process.argv.slice(2);
  const pw = c.inprocess.createInProcessPlaywright();
  const b = await pw.webkit.launch();
  const ctx = await b.newContext({
    ...pw.devices["iPhone 15"],
    ...(process.env.VH
      ? { viewport: { width: 393, height: Number(process.env.VH) } }
      : {}),
  });
  const p = await ctx.newPage();
  await p.goto(url);
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const drawn = await p.evaluate(() => (window.__sized ?? []).length);
    if (drawn >= Number(nArg)) {
      break;
    }
    await p.waitForTimeout(100);
  }
  await p.waitForTimeout(2500);
  const s = pw._connection.toImpl(p).delegate._session;
  await s.send("DOM.enable").catch(() => undefined);
  await s.send("LayerTree.enable");
  const { root } = await s.send("DOM.getDocument");
  const { layers } = await s.send("LayerTree.layersForNode", {
    nodeId: root.nodeId,
  });
  let mem = 0;
  const rows = [];
  for (const l of layers) {
    mem += l.memory || 0;
    let reasons = {};
    try {
      reasons = (
        await s.send("LayerTree.reasonsForCompositingLayer", {
          layerId: l.layerId,
        })
      ).compositingReasons;
    } catch {
      // A layer gone before its reasons were read: none.
    }
    rows.push({
      w: Math.round(l.bounds.width),
      h: Math.round(l.bounds.height),
      mem: l.memory,
      reasons: Object.keys(reasons)
        .filter((reason) => reasons[reason])
        .join(","),
    });
  }
  console.log(
    JSON.stringify({
      layers: layers.length,
      memoryMB: +(mem / 1_048_576).toFixed(1),
    })
  );
  const agg = {};
  for (const r of rows) {
    agg[r.reasons] = agg[r.reasons] || [0, 0];
    agg[r.reasons][0] += 1;
    agg[r.reasons][1] += r.mem || 0;
  }
  for (const [k, [n, m]] of Object.entries(agg)
    .sort((first, second) => second[1][1] - first[1][1])
    .slice(0, 10)) {
    console.log(
      String(n).padStart(4),
      (m / 1_048_576).toFixed(2).padStart(7),
      "MB",
      k
    );
  }
  await b.close();
})();
