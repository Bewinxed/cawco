/**
 * Part of `bun run check`: app.css goes through the build's own rewrites
 * (vite/app-css.ts `appCssRewritten`), the surface ladder's keying among
 * them, as the build ships it, without a `vite build`.
 *
 * Each rewrite throws where it cannot do its work (core ladder-steps.ts: "a
 * rule that steps whose subject it cannot key"), and before this only the
 * dashboard's `vite build` ran them, which `bun run check` never does: the
 * design line's merge stepped `prose-chip:recess`, whose variant's subject
 * named no element, and check passed while the build failed (4a0624b29d).
 *
 * So it makes the sheet the build makes: app.css compiled by the
 * dashboard's Tailwind with every candidate its scanner finds
 * (lib/house-css.ts `tailwindEntry`), then optimized as `@tailwindcss/vite`
 * does in a build (`optimize`, minified: its nesting flattened, which is
 * the sheet the rewrites read there), then rewritten. Then the planted
 * variant (fixtures/ladder-unkeyed) compiled into the same sheet must make
 * the ladder throw, so a check that reads nothing fails here instead of
 * passing in silence.
 *
 * Exits 1 when the real sheet throws, or when the planted one does not.
 */
import { join } from "node:path";
import { optimize } from "@tailwindcss/node";
import { appCssRewritten } from "../vite/app-css";
import {
  type CompiledEntry,
  candidatesIn,
  rel,
  tailwindEntry,
} from "./lib/house-css";

// Read at run time beyond its imports: every source Tailwind's scan reads
// (apps/dashboard/src), the fixture, and Tailwind itself as installed.
export const checkReads = ["apps/dashboard/", "node_modules/"];

const DASHBOARD = join(import.meta.dir, "..");
const APP_CSS = join(DASHBOARD, "src/app.css");
const PLANTED = join(import.meta.dir, "fixtures/ladder-unkeyed");
const UNKEYED = "the surface ladder cannot key a rule that steps";

const fail = (why: string): never => {
  console.error(`ladder-steps: ${why}`);
  process.exit(1);
};

/** The sheet the build hands the rewrites, for these candidates: Tailwind's, optimized as `@tailwindcss/vite` optimizes it in a build. */
const built = (compiled: CompiledEntry, candidates: string[]): string =>
  optimize(compiled.compiler.build(candidates), { file: APP_CSS, minify: true })
    .code;

const entry = await tailwindEntry(APP_CSS);
try {
  await appCssRewritten(built(entry, entry.candidates), APP_CSS);
} catch (error) {
  fail(
    `the build's rewrites of ${rel(APP_CSS)} throw, so \`vite build\` fails:\n  ${String(error)}`
  );
}

const planted = candidatesIn(PLANTED, "*.html").filter((one) =>
  one.includes(":")
);
if (planted.length === 0) {
  fail(`Tailwind's scan found no variant in ${rel(PLANTED)}`);
}
let refused = "";
try {
  // The compiler keeps what it built: these build on the real candidates.
  await appCssRewritten(built(entry, planted), APP_CSS);
} catch (error) {
  refused = String(error);
}
if (!refused.includes(UNKEYED)) {
  fail(
    `the planted variant (${rel(PLANTED)}: ${planted.join(" ")}) ${
      refused
        ? `failed for another reason:\n  ${refused}`
        : "was keyed, so this check would pass a rule the ladder cannot key"
    }`
  );
}
console.log(
  `ladder-steps: the build's rewrites of ${rel(APP_CSS)} run over its ${entry.candidates.length} candidates, and refuse the planted variant (${planted.join(" ")})`
);
