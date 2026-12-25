/**
 * `bun scripts/lint/biome-mocks.ts [--write] [file…]` (part of `bun run
 * check`, and of `bun run lint:fix` with `--write`): Biome over the mock
 * files (lib/ui-mocks.ts), those named or every one, by the rules
 * biome.jsonc gives them. A run of its own: git ignores them, and so does
 * Biome where it reads git's ignore files, a file named to it included
 * ("These paths were provided but ignored"). Handed only files that are
 * there by name, it needs no ignore file to stay out of anything.
 */
import { join } from "node:path";
import { ROOT } from "../lib/repo-files";
import { mockFiles } from "../lib/ui-mocks";

const args = process.argv.slice(2);
const named = args.filter((arg) => !arg.startsWith("--"));
const files = named.length > 0 ? named : mockFiles();
if (files.length === 0) {
  console.log("biome: no mock files here");
  process.exit(0);
}
const ran = Bun.spawnSync(
  [
    join(ROOT, "node_modules/.bin/biome"),
    "check",
    "--vcs-use-ignore-file=false",
    "--no-errors-on-unmatched",
    "--files-ignore-unknown=true",
    ...(args.includes("--write") ? ["--write"] : []),
    ...files,
  ],
  { cwd: ROOT, env: process.env, stdio: ["ignore", "inherit", "inherit"] }
);
process.exit(ran.exitCode ?? 1);
