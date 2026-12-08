/**
 * `bun serve.js [port]`: the built page (build.js) on 0.0.0.0, as a preview
 * origin serves a decision page: the overlay's tag and its key script put in
 * by the hub's own `injectOverlay` (preview proxy.ts), the overlay at its
 * path. No hub stands behind it, so the overlay's doc keeps its picks on the
 * device (its worker's Yjs doc and IndexedDB), judged by the same worker.
 *
 *   /          the decision page (the one page)
 *   /own?s=k   story `k` alone in its own page, the reference
 *   /sweep     every states file's stories in one page, with their clashes
 *   /compare   the one page and the Sidebar's own page side by side
 */
import { existsSync, readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { WRITE_KEY_GLOBAL } from "../../packages/core/src/page-writes";
import { injectOverlay } from "../../packages/preview/src/proxy";

const DIST = join(import.meta.dirname, "dist");
const SHELLS = join(DIST, "page/.cawco/one-page");
const port = Number(process.argv[2] ?? process.env.PORT ?? 4610);
const ARTIFACT = "art-one-page";
const page = (name, overlaid) => {
  const html = readFileSync(join(SHELLS, `${name}.html`), "utf8");
  return new Response(
    overlaid
      ? injectOverlay(html, { artifact: ARTIFACT }, undefined, "spike")
      : html,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );
};
const TYPES = {
  css: "text/css",
  js: "text/javascript",
  wasm: "application/wasm",
  woff2: "font/woff2",
  webp: "image/webp",
  png: "image/png",
};
const file = (path) => {
  const at = normalize(join(DIST, path));
  if (!(at.startsWith(DIST) && existsSync(at))) {
    return new Response("not found", { status: 404 });
  }
  return new Response(Bun.file(at), {
    headers: {
      "content-type":
        TYPES[at.split(".").pop() ?? ""] ?? "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
};
const compare = `<!doctype html><meta charset="utf-8"><title>One page, beside its own</title>
<style>body{margin:0;font:14px system-ui;display:grid;grid-template-columns:1fr 1fr;height:100vh}iframe{border:0;width:100%;height:100%}h1{position:fixed;top:4px;left:8px;margin:0;font-size:12px;opacity:.6}</style>
<iframe src="/" title="The one page"></iframe><iframe src="/own?s=desk" title="The Sidebar on a desk, in its own page"></iframe>`;
Bun.serve({
  port,
  hostname: "0.0.0.0",
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      return page("index", true);
    }
    if (pathname === "/own" || pathname === "/sweep") {
      return page(pathname.slice(1), false);
    }
    if (pathname === "/compare") {
      return new Response(compare, {
        headers: { "content-type": "text/html" },
      });
    }
    if (pathname === "/__cawco/write-key.js") {
      return new Response(
        `window[${JSON.stringify(WRITE_KEY_GLOBAL)}]="spike-key";`,
        {
          headers: {
            "content-type": "text/javascript",
            "cache-control": "no-store",
          },
        }
      );
    }
    if (pathname.startsWith("/__cawco/")) {
      return file(pathname);
    }
    return file(join("page", pathname));
  },
});
console.log(`one page on http://0.0.0.0:${port}/`);
