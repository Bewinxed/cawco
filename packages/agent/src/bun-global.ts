/**
 * bun's global installs as they stand on disk: the package in bun's global
 * dir, and the link in its global bin dir that the PATH finds it by. The two
 * come apart: since 1.4.4 bun replaces a link there only when it points into
 * its own global dir (oven-sh/bun#39745, landed in #44968: "only what Bun
 * made"), so `bun install -g` over any other entry puts the package on,
 * prints `EEXIST: failed to link`, exits 1 and leaves the PATH on the old
 * copy. No flag changes it (`--force` included, read on 1.4.5).
 */

import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { z } from "zod";

/** Where bun puts global packages (`dir`, its `node_modules` in it) and links their bins (`bin`). */
export interface BunGlobal {
  bin: string;
  dir: string;
}

/** `bun pm ls -g`'s first line, `<global dir> node_modules (3 installed)` (bun.com/docs/pm/cli/pm#ls). */
const LISTED_IN = /^(.+) node_modules(?: \(|$)/u;

/** The global dir `bun pm ls -g` names in what it printed. */
export const listedIn = (said: string): string | undefined =>
  LISTED_IN.exec(said.trimStart().split("\n")[0] ?? "")?.[1];

/** bun's count of what did not go on, which `bun install <pkg>` could print and still exit 0 (oven-sh/bun#44989). */
const FAILED = /^Failed to install \d+ packages?\b/mu;

/** Whether a `bun install` that printed `said` says a package did not go on. */
export const saysFailed = (said: string): boolean => FAILED.test(said);

/**
 * What stands at a path in bun's global bin dir, for a package:
 * - `bun`: a link into bun's global dir, which bun keeps on the package;
 * - `stray`: a link to the same package installed in some other
 *   `node_modules` (`copy`, its folder), there or gone since;
 * - `foreign`: a file, or a link to anything else (`to`);
 * - `none`: nothing.
 */
export type BunLink =
  | { kind: "bun" }
  | { copy: string; kind: "stray"; target: string }
  | { kind: "foreign"; to?: string }
  | { kind: "none" };

const realOf = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * The entry at `path` ({@link BunLink}), judged by where the link itself
 * points, one hop: bun's isolated linker makes the package in the global
 * dir a link of its own, into its store, so the file's real path can be
 * outside the global dir for bun's own copy.
 */
export const bunLink = (
  path: string,
  pkg: string,
  { dir }: BunGlobal
): BunLink => {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) {
    return { kind: "none" };
  }
  if (!entry.isSymbolicLink()) {
    return { kind: "foreign" };
  }
  const target = readlinkSync(path);
  const to = resolve(realOf(dirname(path)), target);
  if (
    [dir, realOf(dir)].some((root) =>
      to.startsWith(join(root, "node_modules", sep))
    )
  ) {
    return { kind: "bun" };
  }
  const folder = join(sep, "node_modules", pkg);
  const at = to.lastIndexOf(`${folder}${sep}`);
  return at === -1
    ? { kind: "foreign", to }
    : { kind: "stray", copy: to.slice(0, at + folder.length), target };
};

/** What a package's manifest says of its version and its bins (docs.npmjs.com/cli/configuring-npm/package-json#bin). */
const Manifest = z.object({
  bin: z.record(z.string(), z.string()),
  version: z.string(),
});

/** The copy of `pkg` in bun's global dir: its version, and the file of each of its bins, by name; none when it isn't there whole. */
export const bunCopy = async (
  { dir }: BunGlobal,
  pkg: string
): Promise<{ bins: Record<string, string>; version: string } | undefined> => {
  const root = join(dir, "node_modules", pkg);
  const manifest = Manifest.safeParse(
    await Bun.file(join(root, "package.json"))
      .json()
      .catch(() => undefined)
  );
  return manifest.success
    ? {
        bins: Object.fromEntries(
          Object.entries(manifest.data.bin).map(([name, file]) => [
            name,
            join(root, file),
          ])
        ),
        version: manifest.data.version,
      }
    : undefined;
};
