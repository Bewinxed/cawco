/**
 * The check on the bundles Bun builds at runtime for a
 * browser: the canvas host, the design graph's canvas, the scripts a preview origin serves, the file
 * viewer, the stage host and a preview's stamp (the decision host's is decision-page-check.ts, which also
 * draws a page from it). Each is built as the hub builds it, and each builder
 * refuses a `light-dark()` Bun lowered to switch variables nothing sets
 * (core bundle-css-guard.ts): a stylesheet that reached Bun's CSS bundler
 * again stops here instead of drawing transparent on the canvas. The preview
 * overlay is refused a `rem` too, which is the page's.
 *
 *   bun scripts/runtime-bundles-check.ts
 */
import {
  buildStageHost,
  previewStampFiles,
} from "../packages/agent/src/stage-host/build";
import { builtFiles } from "../packages/core/src/file-viewer";
import { buildGraphCanvas } from "../packages/core/src/graph-canvas";
import { OVERLAY_PATH } from "../packages/core/src/preview/routes";
import { buildCanvasHost } from "../packages/hub/src/canvas-host";
import { OWN_REM } from "../packages/preview/src/overlay/own-rem";
import { hostTokens } from "../packages/preview/src/overlay/tokens";
import { loadScript, PREVIEW_SCRIPTS } from "../packages/preview/src/proxy";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = [
  "apps/dashboard/",
  "design/",
  "packages/",
  "assets/",
  "apps/apple/Packages/CawCoKit/Sources/CawCoDesign/Resources/Fonts/",
];

/** A length of the page's root font size, which a page is free to set: the overlay's is `var(--cawco-rem)` (preview overlay/top-layer.ts `OWN_REM`). */
const PAGE_REM = /(?:\d|\})rem\b/u;
/** The overlay built, refused where a sheet of it is sized by the page's root. */
async function overlayOwnRem(): Promise<void> {
  const text = await loadScript(OVERLAY_PATH);
  const at = text.search(PAGE_REM);
  if (at !== -1) {
    throw new Error(
      `The preview overlay sizes by the page's root font size: ${text.slice(Math.max(0, at - 60), at + 20)}. Write \`calc(var(--cawco-rem) * n)\`.`
    );
  }
}

const DECLARED = /(--[\w-]+)\s*:/gu;
const READ = /var\(\s*(--[\w-]+)/gu;
/**
 * The overlay's host tokens, refused where they read a custom property
 * they don't declare: a custom property inherits through the box's
 * `all: initial`, so the page's own value of it (`--body-size` on its
 * root) would size or colour the overlay. Its own rem is the box's.
 */
function overlayTokensClosed(): Promise<void> {
  const tokens = hostTokens();
  const declared = new Set(
    [...tokens.matchAll(DECLARED)].map((one) => one[1] as string)
  );
  declared.add(OWN_REM);
  const open = [
    ...new Set([...tokens.matchAll(READ)].map((one) => one[1] as string)),
  ].filter((name) => !declared.has(name));
  if (open.length > 0) {
    throw new Error(
      `The preview overlay's tokens read ${open.join(", ")}, which they don't declare, so a page's own value reaches the overlay. Declare each where the tokens are made (core theme-css.ts).`
    );
  }
  return Promise.resolve();
}

const started = performance.now();
const bundles = {
  "canvas host": buildCanvasHost,
  "design graph's canvas": buildGraphCanvas,
  "file viewer": builtFiles,
  "preview overlay tokens": overlayTokensClosed,
  "preview scripts": async () => {
    await Promise.all(PREVIEW_SCRIPTS.map(loadScript));
    await overlayOwnRem();
  },
  "preview stamp": previewStampFiles,
  "stage host": buildStageHost,
} as const;
const failed: string[] = [];
for (const [name, build] of Object.entries(bundles)) {
  try {
    await build();
  } catch (error) {
    failed.push(
      `${name}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
const seconds = ((performance.now() - started) / 1000).toFixed(1);
if (failed.length > 0) {
  console.error(
    `runtime-bundles:check: ${failed.length} of ${Object.keys(bundles).length} bundle(s) failed (${seconds}s)\n${failed.join("\n\n")}`
  );
  process.exit(1);
}
console.log(
  `runtime-bundles:check: ${Object.keys(bundles).length} bundles built, no lowered light-dark() (${seconds}s)`
);
