/**
 * `~/.cawco/workspace-cache`, the one package cache every workspace on a
 * machine read and wrote before each workspace reached the host's own stores
 * (host-stores.ts), taken away: the folder itself, once no boundary of an
 * older build still binds it, and in each clone the `node_modules` whose
 * links lead into it, before the clone's next boundary starts.
 *
 * Nothing else names the folder: this module only finds what still points
 * there and removes it.
 */

import { readdirSync, readFileSync } from "node:fs";
import { lstat, readdir, readlink, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { removeTree } from "./remove-tree";

/** The folder every workspace shared before. */
const RETIRED = join(homedir(), ".cawco", "workspace-cache");

/** Whether `path` lies in the retired folder. */
const inRetired = (path: string): boolean =>
  path === RETIRED || path.startsWith(`${RETIRED}/`);

const NUMERIC = /^\d+$/u;

/** A mountinfo path as the kernel escapes it (`\040` for a space). */
const OCTAL_ESCAPE = /\\([0-7]{3})/gu;

/**
 * Linux: whether any process's mount table still holds a mount in the
 * retired folder: a sandbox of an older build, which srt bound it into
 * writable, still runs, and its work may be writing there.
 */
const stillBound = (): boolean => {
  if (process.platform !== "linux") {
    return false;
  }
  const seen = new Set<string>();
  let pids: string[];
  try {
    pids = readdirSync("/proc");
  } catch {
    return false;
  }
  for (const name of pids) {
    if (!NUMERIC.test(name)) {
      continue;
    }
    let table: string;
    try {
      table = readFileSync(`/proc/${name}/mountinfo`, "utf8");
    } catch {
      // Gone since it was listed, or not ours to read.
      continue;
    }
    if (seen.has(table)) {
      continue;
    }
    seen.add(table);
    for (const line of table.split("\n")) {
      const at = (line.split(" ")[4] ?? "").replace(
        OCTAL_ESCAPE,
        (_, code: string) => String.fromCharCode(Number.parseInt(code, 8))
      );
      if (at && inRetired(at)) {
        return true;
      }
    }
  }
  return false;
};

/** The removal under way, which every caller meanwhile shares. */
let retiring: Promise<void> | undefined;

/**
 * Takes the retired folder away once nothing binds it ({@link stillBound}):
 * renamed aside in one step, so no new write lands in what is being
 * removed, then removed. Run as the agent starts and after each boundary
 * start; one removal at a time. Says what it did in the log.
 */
export const retireWorkspaceCache = (): Promise<void> => {
  retiring ??= (async () => {
    if (!(await lstat(RETIRED).catch(() => undefined))) {
      return;
    }
    if (stillBound()) {
      console.info(
        `[workspace] ${RETIRED} is still bound into a sandbox of an older build, so it is removed once that sandbox ends`
      );
      return;
    }
    const aside = `${RETIRED}.removing-${Date.now()}`;
    await rename(RETIRED, aside);
    const started = Date.now();
    await removeTree(aside);
    console.info(
      `[workspace] removed ${RETIRED}, the package cache workspaces shared before each reached the host's own stores, in ${Date.now() - started} ms`
    );
  })().finally(() => {
    retiring = undefined;
  });
  return retiring;
};

/**
 * Removes clone `clone`'s `node_modules` when its links lead into the
 * retired folder: its own `node_modules` a link to a folder there (a Linux
 * clone's `modules/<id>`), or a package in it, or in Bun's `.bun` or pnpm's
 * `.pnpm` in it, a link into the folder's stores. Every such link dangles
 * once the folder goes, and Bun's frozen install answers "no changes" over
 * dangling links. Run only before a boundary starts with nothing of the
 * workspace running. Answers whether it removed it.
 */
export const dropRetiredModules = async (clone: string): Promise<boolean> => {
  const modules = join(clone, "node_modules");
  const info = await lstat(modules).catch(() => undefined);
  if (!info) {
    return false;
  }
  const leadsIn = async (link: string): Promise<boolean> => {
    const target = await readlink(link).catch(() => undefined);
    return target !== undefined && inRetired(resolve(link, "..", target));
  };
  let retired = info.isSymbolicLink() && (await leadsIn(modules));
  if (!retired && info.isDirectory()) {
    const dirs = [modules, join(modules, ".bun"), join(modules, ".pnpm")];
    for (const dir of dirs) {
      const entries = await readdir(dir).catch(() => [] as string[]);
      for (const entry of entries) {
        if (await leadsIn(join(dir, entry))) {
          retired = true;
          break;
        }
      }
      if (retired) {
        break;
      }
    }
  }
  if (!retired) {
    return false;
  }
  await removeTree(modules);
  return true;
};
