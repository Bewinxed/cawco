/**
 * `bun serve.js [port]`: the built page (build.js) on 0.0.0.0, as a preview
 * origin serves a decision page: the overlay's tag and its key script put in
 * by the hub's own `injectOverlay` (preview proxy.ts), the overlay at its
 * path. No hub stands behind it, so the overlay's doc keeps its picks on the
 * device (its worker's Yjs doc and IndexedDB), judged by the same worker.
 * With $PORT set, CawCo serves it through its preview proxy, which puts the
 * overlay in itself, so the page goes out without one.
 *
 *   /          the decision page (the one page)
 *   /own?s=k   story `k` alone in its own page, the reference
 *   /sweep     every states file's stories in one page, with their clashes
 *   /compare   the decision page beside the Sidebar's own page, each named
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
/** The decision page beside the same story alone: each side named in the page, both frames one height. */
const compare = `<!doctype html><html lang="en"><meta charset="utf-8"><title>The one page beside the story's own page</title>
<style>
  body { margin: 0; height: 100vh; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: auto 1fr; gap: 0 1px; background: #d8d8d8; font: 500 14px/1.4 system-ui, sans-serif; color: #1c1b1a; }
  h2 { margin: 0; padding: 10px 16px; font: inherit; background: #f4f4f3; }
  iframe { border: 0; width: 100%; height: 100%; display: block; background: #fff; }
</style>
<h2>One page: the sidebar as an option on the decision page</h2>
<h2>The same story in its own page</h2>
<iframe src="/" title="One page: the sidebar as an option on the decision page"></iframe>
<iframe src="/own?s=desk" title="The same story in its own page"></iframe>
</html>`;
Bun.serve({
  port,
  hostname: "0.0.0.0",
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      // Served by CawCo (it sets PORT), its preview proxy puts the overlay in; a second one throws.
      return page("index", !process.env.PORT);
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
