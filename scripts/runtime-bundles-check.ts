/**
 * The check on the bundles Bun builds at runtime for a
 * browser: the canvas host, the design graph's canvas, the scripts a preview origin serves, the file
 * viewer, the stage host and the Next stamp loader (the decision host's is decision-page-check.ts, which also
 * draws a page from it). Each is built as the hub builds it, and each builder
 * refuses a `light-dark()` Bun lowered to switch variables nothing sets
 * (core bundle-css-guard.ts): a stylesheet that reached Bun's CSS bundler
 * again stops here instead of drawing transparent on the canvas.
 *
 *   bun scripts/runtime-bundles-check.ts
 */
import {
  buildNextStampLoader,
  buildPreviewHost,
  buildStageHost,
} from "../packages/agent/src/stage-host/build";
import { builtFiles } from "../packages/core/src/file-viewer";
import { buildGraphCanvas } from "../packages/core/src/graph-canvas";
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

const started = performance.now();
const bundles = {
  "canvas host": buildCanvasHost,
  "design graph's canvas": buildGraphCanvas,
  "file viewer": builtFiles,
  "preview host": buildPreviewHost,
  "preview scripts": () => Promise.all(PREVIEW_SCRIPTS.map(loadScript)),
  "stamp loader": buildNextStampLoader,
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
