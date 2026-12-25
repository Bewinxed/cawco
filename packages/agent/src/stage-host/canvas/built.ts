/**
 * The design graph's page drawn from a design's build (core stage-build.ts
 * `BuiltCanvas`), with no stage behind it: what the preview server serves a
 * person's panel at the canvas's own address (hub graph-host.ts). It is the
 * canvas page (runtime.ts) as this CawCo has it, over the width document and
 * the states files the build holds, so it draws a build however old.
 */
import type { BootOptions } from "./page";
import { boot } from "./runtime";

/** Bundled in by the hub (graph-host.ts `buildGraphHost`): CawCo's tokens, and the house faces' rules, each naming its file by its place beside this script. */
declare const __CANVAS_FACES__: string;
declare const __CANVAS_TOKENS__: string;

/** The faces' files, as this script's address says where it stands. */
const FACE_URL = /url\(["']?([\w.-]+\.woff2)["']?\)/gu;
const beside = (file: string) => new URL(file, import.meta.url).href;

/** What the preview server writes into the page for it (hub graph-host.ts `graphPage`): the root it was built at, and where its files are. */
const said: Pick<BootOptions, "built" | "root"> = JSON.parse(
  document.getElementById("cawco-built")?.textContent ?? "{}"
);

boot({
  ...said,
  tokens: __CANVAS_TOKENS__,
  faces: __CANVAS_FACES__.replaceAll(
    FACE_URL,
    (_, file: string) => `url("${beside(file)}")`
  ),
});
