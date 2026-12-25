/**
 * `bun scripts/icon-imports-check.ts` (part of `bun run check`): an
 * unplugin-icons module (`~icons/<set>/<name>`, or its `virtual:icons/`
 * form) is imported in packages/icons alone. DESIGN.md's Solar Duotone Rule:
 * "Every product icon is Solar's bold-duotone cut, imported through
 * `$lib/icons.ts`"; the barrel there re-exports @cawco/icons, which the
 * dashboard's dev server pre-bundles into one module (vite.config.ts
 * `optimizeDeps.include`), as it does the brand marks' `@cawco/icons/marks`. An icon imported anywhere else is a module of its
 * own, compiled on request, and a request of its own on every page that
 * loads it. Searched over every tracked and untracked file of the
 * repository, and its mock files; a quote before the id is an import's specifier, where a
 * comment names the id in backticks. Prints `file:line: text`; exits 1 on
 * any.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { mockFiles } from "./lib/ui-mocks";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["./"];

const ROOT = resolve(import.meta.dir, "..");
const SPECIFIER = "['\"](~icons|virtual:icons)/";
const IMPORTED = new RegExp(SPECIFIER, "u");

const out =
  await Bun.$`git grep --untracked -nE -e ${SPECIFIER} -- . ${":!packages/icons/"}`
    .cwd(ROOT)
    .nothrow()
    .quiet();
if (out.exitCode > 1) {
  console.error(`git grep failed: ${out.stderr.toString().trim()}`);
  process.exit(2);
}
/** The mock files', which git ignores and so greps none of. */
const inMocks = mockFiles().flatMap((file) =>
  readFileSync(join(ROOT, file), "utf8")
    .split("\n")
    .flatMap((line, at) =>
      IMPORTED.test(line) ? [`${file}:${at + 1}:${line}`] : []
    )
);
const hits = [
  ...out.stdout.toString().trim().split("\n").filter(Boolean),
  ...inMocks,
];
if (hits.length > 0) {
  console.log(
    `An icon is imported from the barrel, never from unplugin-icons directly (icons are imported through \`#lib/icons.js\`, the dashboard's one icon module). Name it in packages/icons/src/index.ts and import it from #lib/icons.js (a brand mark: packages/icons/src/marks.ts, imported from @cawco/icons/marks):\n${hits.map((hit) => `  ${hit}`).join("\n")}`
  );
  process.exit(1);
}
console.log(
  "icon imports: every ~icons/ module is imported in packages/icons alone"
);
