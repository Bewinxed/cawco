/**
 * EVERY FOLDER OF A PERSON'S A WORKSPACE HAS WRITTEN IN on this machine, by
 * its real path: one a place's sandbox worked in, or one a view's or a
 * copy's work was landed in. What was put there stays after the workspace
 * has gone, so the list is the machine's and outlives them all. A folder
 * joins it before the first write. Each says how it was written in: `place`,
 * by a place's sandbox itself; `folder`, by a landing.
 */
import { realpath } from "node:fs/promises";
import { z } from "zod";
import { makeKeyedLock } from "./keyed-lock";
import { writtenFoldersPath } from "./paths/cawco";
import { workspacePlaceFoldersFile } from "./paths/workspace";
import { isDamagedRecord, readRecord, writeStateFile } from "./state-file";

const WrittenSchema = z.object({
  folder: z.string(),
  kind: z.enum(["folder", "place"]),
});
export type Written = z.infer<typeof WrittenSchema>;

/** The folders on the list; throws when it can't be read. */
export const writtenFolders = async (): Promise<Written[]> =>
  (await readRecord(writtenFoldersPath(), z.array(WrittenSchema))) ?? [];

const keeping = makeKeyedLock<"folders">();

/** `folders` on the list as `kind` from now on, each by its real path; one that is gone, by the path it had. */
export const keepWritten = (
  kind: Written["kind"],
  folders: readonly string[]
): Promise<void> =>
  keeping.run("folders", async () => {
    const kept = await writtenFolders().catch(damaged);
    if (!kept) {
      return;
    }
    const has = new Set(
      kept.filter((one) => one.kind === kind).map(({ folder }) => folder)
    );
    const real = await Promise.all(
      folders.map((folder) => realpath(folder).catch(() => folder))
    );
    const fresh = [...new Set(real)].filter((folder) => !has.has(folder));
    if (fresh.length > 0) {
      const all = [...kept, ...fresh.map((folder) => ({ folder, kind }))];
      await writeStateFile(writtenFoldersPath(), `${JSON.stringify(all)}\n`);
    }
  });

/** For a list that can't be read: it stays as it is, as every folder counts as written while it does (workspace-policy.ts `checkoutFile`). */
const damaged = (error: unknown): undefined => {
  if (!isDamagedRecord(error)) {
    throw error;
  }
  console.warn(`[written-folders] ${error.message}`);
};

/** What workspace `id`'s own record says a place's sandbox has written in (paths/workspace.ts `workspacePlaceFoldersFile`), on the list before that record goes with it. */
export const keepPlaceWritten = async (id: string): Promise<void> => {
  const own = await readRecord(
    workspacePlaceFoldersFile(id),
    z.array(z.string())
  ).catch(damaged);
  if (own) {
    await keepWritten("place", own);
  }
};
