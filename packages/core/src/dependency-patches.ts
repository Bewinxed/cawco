import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { LOCKFILES } from "@cawco/core/deps";
import { isRecord } from "@cawco/core/is-record";

/** The folders a package manager keeps its patches in, beside the lockfile: bun's, pnpm's and patch-package's, then Yarn's (Vite's own list, `getLockfileHash`). */
const PATCH_FOLDERS = ["patches", ".yarn/patches"];

/** The patches package.json `manifest` names (bun's `patchedDependencies`, pnpm's under `pnpm`), wherever they are kept. */
function namedPatches(manifest: unknown): string[] {
  if (!isRecord(manifest)) {
    return [];
  }
  const { patchedDependencies, pnpm } = manifest;
  return [
    patchedDependencies,
    isRecord(pnpm) ? pnpm.patchedDependencies : undefined,
  ]
    .flatMap((one) => (isRecord(one) ? Object.values(one) : []))
    .filter((file): file is string => typeof file === "string");
}

/**
 * The dependency patches the project installed at `dir` applies, absolute
 * and sorted: an install reads each beside the lockfile, which names a patch
 * and never its content.
 */
export function patchFiles(dir: string): string[] {
  const kept = PATCH_FOLDERS.map((folder) => join(dir, folder))
    .filter((folder) => existsSync(folder))
    .flatMap((folder) =>
      readdirSync(folder)
        .filter((name) => name.endsWith(".patch"))
        .map((name) => join(folder, name))
    );
  const own = join(dir, "package.json");
  let named: string[] = [];
  try {
    named = namedPatches(JSON.parse(readFileSync(own, "utf8")));
  } catch {
    // No package.json, or one its package manager refuses in its own words.
  }
  return [...new Set([...kept, ...named.map((file) => resolve(dir, file))])]
    .filter((file) => existsSync(file))
    .sort();
}

/** The folder the project `root` stands in installs from: the nearest from it up that holds a lockfile; null for none. */
export function installRoot(root: string): string | null {
  for (let dir = root; ; dir = dirname(dir)) {
    if (LOCKFILES.some((name) => existsSync(join(dir, name)))) {
      return dir;
    }
    if (dirname(dir) === dir) {
      return null;
    }
  }
}
