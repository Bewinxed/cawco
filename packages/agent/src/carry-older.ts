/**
 * WHAT AN AGENT OF 0.1.22 OR BEFORE LEAVES IN A CARRY. An update that is
 * rolled back brings one back, and it makes a workspace again from what this
 * build put away. It knows neither the files git ignored of a clone, nor
 * permissions, nor what was staged, nor a name that is no UTF-8, and says
 * nothing of any of them. So as the carry is written, each such part is
 * answered as what its session did not get back (core `WorkspaceArchived`
 * `forOlder`): the hub keeps that on the workspace's row, where the older hub
 * reads it. The carry keeps the same list, and a build that knows them all
 * answers it as settled once it made the workspace again
 * (`WorkspaceCheckout` `settled`), whatever of the row an older hub kept.
 */
import { join } from "node:path";
import { pathWords } from "@cawco/core/path-words";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { carryWords } from "@cawco/core/words/carry";
import type { CarryLeft } from "@cawco/core/workspace/controls";
import { namedAndMore } from "@cawco/providers/names";
import { z } from "zod";
import { bytesOf, statAt, textOf } from "./byte-names";
import {
  APART_DIRS,
  bytesPart,
  carriesOf,
  forOlderFile,
  IGNORED_DIR,
  PUT_BACK,
  partAt,
  READ_FIRST,
} from "./carry";
import type { Respelled } from "./layer";

/** What of a workspace's carry only its writer can say, each by its paths (text-names.ts `textName`). */
export interface PastOlder {
  /** Entries whose permissions only `marks.json` has. */
  closed?: readonly string[];
  /** Deleted files whose names are no UTF-8. */
  deleted?: readonly string[];
  /** Folders it made with nothing in them, where only `deleted.json` says so. */
  folders?: readonly string[];
  ignored?: readonly string[];
  /** What it spelled anew. */
  respelled?: readonly Respelled[];
  /** Entries whose attributes, a Finder tag among them, only `marks.json` has. */
  tagged?: readonly string[];
}

/** What the session of the carry `carry` is told when an agent of 0.1.22 or before makes its workspace again; nothing for a carry that one reads whole. The carry keeps it too ({@link notesForOlder}). */
export const leftToOlder = async (
  carry: string,
  { closed, deleted, folders, ignored, respelled = [], tagged }: PastOlder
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
  const renamed = respelled.filter(({ isFolder }) => isFolder);
  const notes = [
    ...named(ignored, IGNORED_DIR, carryWords.ignoredOnes),
    ...apart,
    ...named(deleted, "deleted.json", carryWords.oddDeleted),
    ...named(folders, "deleted.json", carryWords.madeFolders),
    ...named(closed, "marks.json", carryWords.permissions),
    ...named(tagged, "marks.json", carryWords.tags),
    ...(renamed.length > 0
      ? [left(carryWords.respelled(renamed), "since.json")]
      : []),
    ...((await has("staged.patch"))
      ? [left(carryWords.staged, "staged.patch")]
      : []),
    ...((await has(PUT_BACK)) ? [left(carryWords.untoldBack, PUT_BACK)] : []),
    ...((await has(READ_FIRST))
      ? [left(carryWords.untoldBack, READ_FIRST)]
      : []),
  ];
  if (notes.length > 0) {
    await writeStateFile(forOlderFile(carry), JSON.stringify(notes));
  }
  return notes;
};

const NotesSchema = z.array(
  z.object({ at: z.string(), what: z.string(), why: z.string() })
);

/** Every note for an older build that a carry of workspace `id` keeps ({@link leftToOlder}), word for word as it was answered. */
export const notesForOlder = async (id: string): Promise<CarryLeft[]> => {
  const all = await Promise.all(
    (await carriesOf(id)).map((carry) =>
      readRecord(forOlderFile(carry), NotesSchema)
    )
  );
  return all.flatMap((notes) => notes ?? []);
};
