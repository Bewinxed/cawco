/** What no copy a delegate reads whole may hold of the person's disk (layer.ts, host-stores.ts), told by what each is on the disk and never by how it is spelled. */
import { lstat, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { credentialStores } from "@cawco/core/paths/host-policy";
import { cawcoHomeDir } from "@cawco/core/paths/roots";
import { resolveDenied } from "@cawco/core/workspace-judge";

/** An entry of a disk, whatever it is called: a path's case and its accents may be spelled more than one way on APFS. */
export const entryId = ({ dev, ino }: { dev: bigint; ino: bigint }): string =>
  `${dev}:${ino}`;

/** `name` as every spelling of it reads, by its case and by how its accents are composed. By way of the upper case, which has one letter for the two of `s` and `\u{17f}`. */
export const folded = (name: string): string =>
  name.normalize("NFD").toUpperCase().toLowerCase().normalize("NFD");

/**
 * `name` as every spelling of it that names one entry of the disk reads: on
 * macOS a name's case and how its accents are composed tell no two apart
 * (APFS, "case-insensitive" and "normalization-insensitive").
 */
export const spelled = (name: string): string =>
  process.platform === "darwin" ? folded(name) : name;

/** The entries left out of a copy, and the folders above them, each by {@link entryId}. */
export interface KeptOut {
  above: ReadonlySet<string>;
  /** Those not there yet, each by the folder it would be in and its name ({@link nameIn}): one may come while the copy is made. */
  coming: ReadonlySet<string>;
  out: ReadonlySet<string>;
}

/** The entry `name` of the folder `id` ({@link entryId}), whatever its case. */
export const nameIn = (id: string, name: string): string =>
  `${id}/${spelled(name)}`;

/**
 * What no copy holds, by entry: every credential store (core
 * paths/host-policy.ts `credentialStores`), as named and as resolved,
 * CawCo's own home and `~/.worktrees`, where a copy itself may lie; and the
 * folders above them, which are gone into. The boundary denies each of them
 * at the person's own path alone, and a workspace reads its copies whole: a
 * store copied is a store given away.
 */
export const keptOut = async (): Promise<KeptOut> => {
  const above = new Set<string>();
  const coming = new Set<string>();
  const out = new Set<string>();
  const named = [
    ...credentialStores(),
    cawcoHomeDir(),
    join(homedir(), ".worktrees"),
  ];
  const paths = new Set(named.flatMap((path) => [path, resolveDenied(path)]));
  for (const path of paths) {
    // The entry itself: of a link, the link, its target being a path of its
    // own here. One this process may not look up it can't copy either.
    const found = await lstat(path, { bigint: true }).catch(() => undefined);
    if (found) {
      out.add(entryId(found));
    }
    let isThere = found !== undefined;
    for (let at = path; at !== dirname(at); at = dirname(at)) {
      const folder = dirname(at);
      const over = await stat(folder, { bigint: true }).catch(() => undefined);
      if (!over) {
        continue;
      }
      if (!isThere) {
        // The first part of it that is missing: whatever comes there is its.
        coming.add(nameIn(entryId(over), basename(at)));
        isThere = true;
      }
      above.add(entryId(over));
    }
  }
  return { above, coming, out };
};
