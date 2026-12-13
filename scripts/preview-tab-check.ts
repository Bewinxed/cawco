/**
 * `bun scripts/preview-tab-check.ts` (part of `bun run check`): an
 * artifact's own tab (`/preview/<id>`, routes/preview/[id]) loads the
 * artifact pane and what the pane reads, and nothing of the app around it.
 * The owner's pick for the panel's Open in new tab (2026-12-13): "same
 * preview, own tab, but don't load the dashboard's code and needless code".
 * The pane reads what is the app's through its host (preview/pane-fleet.ts),
 * so the tab reaches none of the app's stores, its socket, its board or its
 * shell.
 *
 * The graph is the tab's imports from source (lib/import-graph.ts), from
 * what it loads: its page, the root layout and the client hooks. A
 * type-only import is erased and not followed; a dynamic `import()` is
 * followed, since the tab runs the ones its pane loads as it is used (the
 * comment kit as the page settles). No build: the graph holds every module
 * a build's chunks for the tab can hold (first-paint-chunks.ts keeps the
 * shell's chunk out of what the tab loads on demand).
 *
 * Prints each forbidden file the tab reaches with the chain that reaches
 * it; exits 1 on any.
 */

import { importGraph } from "./lib/import-graph";
import { repoFiles } from "./lib/repo-files";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/dashboard/src/"];

const SRC = "apps/dashboard/src/";
const CODE = /\.(?:svelte|ts|js|mjs)$/u;

/** What the tab loads first. */
const ENTRIES = [
  "routes/preview/[id]/+page.svelte",
  "routes/preview/[id]/+page.ts",
  "routes/+layout.svelte",
  "routes/+layout.ts",
  "hooks.client.ts",
];

/** The app's: its stores, its socket and what it reads, the board, the shell and the routes inside it. */
const FORBIDDEN = [
  /^lib\/cawco\/stores\//u,
  /^lib\/cawco\/hub\//u,
  /^lib\/cawco\/board\.svelte\.ts$/u,
  /^lib\/cawco\/Shell\.svelte$/u,
  /^lib\/cawco\/workspace\/workspace\.svelte\.ts$/u,
  /^routes\/\(app\)\//u,
];

const present = repoFiles();
const graph = importGraph(
  present.filter((file) => file.startsWith(SRC) && CODE.test(file)),
  new Set(present)
);

/** What a file loads: its value imports inside the dashboard, static and dynamic. */
const loaded = (file: string): string[] =>
  (graph.get(file) ?? []).flatMap((edge) =>
    edge.file && graph.has(edge.file) && !edge.typeOnly ? edge.file : []
  );

const parent = new Map<string, string | null>();
const queue: string[] = [];
for (const entry of ENTRIES) {
  const file = `${SRC}${entry}`;
  if (graph.has(file)) {
    parent.set(file, null);
    queue.push(file);
  }
}
if (!parent.has(`${SRC}${ENTRIES[0]}`)) {
  console.log(`${SRC}${ENTRIES[0]} is gone: the tab's check reads nothing`);
  process.exit(1);
}
const reached: string[] = [];
while (queue.length > 0) {
  const file = queue.shift() as string;
  const local = file.slice(SRC.length);
  if (FORBIDDEN.some((rule) => rule.test(local))) {
    reached.push(file);
    continue;
  }
  for (const next of loaded(file)) {
    if (!parent.has(next)) {
      parent.set(next, file);
      queue.push(next);
    }
  }
}
for (const file of reached) {
  const chain: string[] = [];
  for (let at: string | null | undefined = file; at; at = parent.get(at)) {
    chain.unshift(at.slice(SRC.length));
  }
  console.log(
    `/preview/<id> reaches ${file.slice(SRC.length)}:\n  ${chain.join("\n  → ")}`
  );
}
console.log(
  reached.length === 0
    ? `/preview/<id>: ${parent.size} modules, none of the app's`
    : `/preview/<id>: ${parent.size} modules, ${reached.length} of the app's`
);
process.exit(reached.length === 0 ? 0 : 1);
