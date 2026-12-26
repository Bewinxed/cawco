/**
 * WHAT AN AGENT OF 0.1.20 OR BEFORE LEAVES IN A CARRY. An update that is
 * rolled back brings one back, and it makes a workspace again from what this
 * build put away. It knows neither the files git ignored of a clone, nor
 * permissions, nor what was staged, nor a name that is no UTF-8, and says
 * nothing of any of them. So as the carry is written, each such part is
 * answered as what its session did not get back (core `WorkspaceArchived`
 * `forOlder`): the hub keeps that on the workspace's row, where the older hub
 * reads it, and passes over it once a build that knows them all made the
 * workspace again (`WorkspaceCheckout` `tellsAll`).
 */
import { join } from "node:path";
import { pathWords } from "@cawco/core/path-words";
import { carryWords } from "@cawco/core/words/carry";
import type { CarryLeft } from "@cawco/core/workspace/controls";
import { namedAndMore } from "@cawco/providers/names";
import { bytesOf, statAt, textOf } from "./byte-names";
import { APART_DIRS, bytesPart, IGNORED_DIR, PUT_BACK, partAt } from "./carry";

/** What of a workspace's carry only its writer can say, each by its paths (text-names.ts `textName`). */
export interface PastOlder {
  /** Entries whose permissions, tags or locks only `marks.json` has. */
  closed?: readonly string[];
  /** Deleted files whose names are no UTF-8. */
  deleted?: readonly string[];
  /** Folders it made with nothing in them, where only `deleted.json` says so. */
  folders?: readonly string[];
  ignored?: readonly string[];
  /** Folders whose names it spelled anew. */
  respelled?: readonly string[];
}

/** What the session of the carry `carry` is told when an agent of 0.1.20 or before makes its workspace again; nothing for a carry that one reads whole. */
export const leftToOlder = async (
  carry: string,
  { closed, deleted, folders, ignored, respelled }: PastOlder
): Promise<CarryLeft[]> => {
  const has = async (part: string): Promise<boolean> =>
    Boolean((await statAt(bytesOf(join(carry, part))))?.size);
  const named = (
    paths: readonly string[] | undefined,
    part: string,
    what: (named: string) => string
  ): CarryLeft[] =>
    paths?.length ? [left(what(namedAndMore(paths.map(pathWords))), part)] : [];
  const left = (what: string, part: string): CarryLeft => ({
    at: carry,
    what,
    why: carryWords.olderLeaves(part),
  });
  const apart: CarryLeft[] = [];
  for (const name of ["excluded", APART_DIRS.folder, "changes"]) {
    const part = bytesPart(name);
    const { files, links } = await partAt(join(carry, part));
    apart.push(
      ...named(
        [...files.keys(), ...links.keys()].map(textOf),
        part,
        carryWords.oddNames
      )
    );
  }
  return [
    ...named(ignored, IGNORED_DIR, carryWords.ignoredOnes),
    ...apart,
    ...named(deleted, "deleted.json", carryWords.oddDeleted),
    ...named(folders, "deleted.json", carryWords.madeFolders),
    ...named(closed, "marks.json", carryWords.permissions),
    ...named(respelled, "since.json", carryWords.respelled),
    ...((await has("staged.patch"))
      ? [left(carryWords.staged, "staged.patch")]
      : []),
    ...((await has(PUT_BACK)) ? [left(carryWords.untoldBack, PUT_BACK)] : []),
  ];
};
