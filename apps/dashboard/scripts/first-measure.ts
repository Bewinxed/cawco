/**
 * Writes the first paint's script (src/lib/cawco/transcript/
 * first-measure.generated.ts): scripts/first-measure.entry.ts and what it imports,
 * bundled for the browser into one script the root layout runs before the
 * page is drawn (routes/+layout.svelte). The page measures its composer's
 * stack with the same functions (stack-geometry.ts, stack-floors.ts), so the
 * first paint draws what the page then takes up; the bundle is kept from
 * those files, never written by hand.
 *
 *   bun run first-measure
 *   bun scripts/first-measure.ts --check   (part of `bun run check`: writes
 *     nothing, and fails when the committed file is not what the build makes)
 */
import { join } from "node:path";
import { formatText } from "../../../scripts/fmt";
import { writeOrCheck } from "./lib/generated";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = [
  "apps/dashboard/src/lib/cawco/transcript/",
  "apps/dashboard/scripts/first-measure.entry.ts",
];

const OUT = "src/lib/cawco/transcript/first-measure.generated.ts";
const DASHBOARD = join(import.meta.dir, "..");

const built = await Bun.build({
  entrypoints: [join(DASHBOARD, "scripts/first-measure.entry.ts")],
  format: "iife",
  minify: true,
  target: "browser",
});
if (!built.success) {
  throw new AggregateError(built.logs, "first-measure.entry.ts did not build");
}
const script = (await built.outputs[0].text()).trim();
if (script.includes("</script")) {
  throw new Error("The first paint's script would end its own script element.");
}

const made = await formatText(
  OUT,
  `/**
 * The first paint's script, built from first-measure.entry.ts by
 * scripts/first-measure.ts (\`bun run first-measure\`): generated, never
 * edited by hand: the script element the root layout draws, which runs
 * before the page is drawn.
 */
export const FIRST_MEASURE_HTML = ${JSON.stringify(`<script>${script}</script>`)};
`
);

await writeOrCheck({
  made,
  name: "first-measure",
  out: OUT,
  stale: "is unlike what the build makes",
  standing: "the first paint's script is what the build makes",
});
