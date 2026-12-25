/**
 * `bun run typecheck`: the type errors of the whole tree, every `.ts` and
 * `.svelte` file, and nothing else: the quick check while working. `bun run
 * check` runs the same type check among the rest.
 *
 * `svelte-kit sync` first: a route's `$types` and the dashboard's generated
 * tsconfig are files the build reads, so on ones an edit to a route left
 * behind it passes over an error. Then `golar tsc -b` over the root
 * tsconfig.json, which names every project; one whose inputs are unchanged is
 * not checked again.
 */
import { join } from "node:path";
import { installedOrExit } from "./lib/installed";

installedOrExit("bun run typecheck");

const ROOT = join(import.meta.dir, "..");
const DASHBOARD = join(ROOT, "apps/dashboard");

const step = (cwd: string, argv: string[]): void => {
  const { exitCode } = Bun.spawnSync(argv, {
    cwd,
    env: process.env,
    stdio: ["inherit", "inherit", "inherit"],
  });
  if (exitCode !== 0) {
    process.exit(exitCode || 1);
  }
};

step(DASHBOARD, [join(DASHBOARD, "node_modules/.bin/svelte-kit"), "sync"]);
step(ROOT, [join(ROOT, "node_modules/.bin/golar"), "tsc", "-b"]);
