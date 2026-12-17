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

const started = performance.now();
const bundles = {
  "canvas host": buildCanvasHost,
  "design graph's canvas": buildGraphCanvas,
  "file viewer": builtFiles,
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
