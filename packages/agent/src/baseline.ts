/**
 * THE BASELINE OF A FOLDER WORKSPACE: what its folder had as its work began,
 * which a landing compares the folder with, path by path (folder-landing.ts).
 * It is a table (baseline-table.ts) of every entry there, each by what it is
 * and says (version.ts), so it means the same after a restart, a move or a
 * put-away. It is taken once, before anything of the workspace can write
 * ({@link takeBaseline}), and is never changed or taken again: a put-away
 * hands it to the carry, and the workspace made again gets it back
 * ({@link sameTable}).
 *
 * What keeps a start quick is one table a folder, kept between workspaces: a
 * start walks the folder, reads the files that changed since, and the new
 * table is the workspace's too, by a hard link, as none is ever changed in
 * place. That one is a saving alone. A table that is wrong of a file can
 * make a conflict of it and never lets one through, since a landing compares
 * what the file says.
 *
 * A start waits {@link BASELINE_MS} for it at most. What was not read by then
 * the baseline doesn't know, so it is a conflict where the work changes it;
 * the folder's own table is read to its end in the background for the next
 * start, and never added to the baseline of the workspace that began: that
 * would take in what someone changed since.
 */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { cawcoHomeDir } from "@cawco/core/paths/roots";
import { standalone } from "@cawco/core/runtime";
import {
  isStrayTemporary,
  placeStreamedFile,
  temporaryFor,
} from "@cawco/core/state-file";
import { Effect, Schema } from "effect";
import type { PassAsk, PassSaid } from "./baseline-pass";
import { folderOfTable } from "./baseline-table";
import type { PassAnswer, PassAsked } from "./baseline-worker";
import { runPromise } from "./daemon-runtime";
import { errorText } from "./session-log";
import { nameBytes } from "./text-names";

/** How long a start waits for its baseline. */
// @limit measured: a folder of a million small files is read whole in 7.7 s and looked at again in 3.1 s (Linux, warm, 2026-12-28), so only the first start in a larger one, or one the disk has to fetch, reaches it
const BASELINE_MS = 10_000;

/** Where the thread is: the binary's own entry when compiled, the source beside this file otherwise. */
const WORKER_URL = new URL(
  standalone ? "./scripts/binary/baseline-worker.js" : "./baseline-worker.ts",
  import.meta.url
);

/** A pass that came to no table. */
class PassFailed extends Schema.TaggedError<PassFailed>()("PassFailed", {
  message: Schema.String,
}) {}

/** One pass (baseline-pass.ts) on a thread of its own, which goes with it. */
const passed = (asked: PassAsked): Effect.Effect<PassSaid, PassFailed> =>
  Effect.acquireUseRelease(
    Effect.sync(() => new Worker(WORKER_URL, { ref: !asked.isLeast })),
    (thread) =>
      Effect.callback<PassSaid, PassFailed>((resume) => {
        const failed = (message: string): void =>
          resume(new PassFailed({ message }));
        thread.onmessage = ({ data }: MessageEvent<PassAnswer>) => {
          if ("error" in data) {
            failed(data.error);
          } else {
            resume(Effect.succeed(data));
          }
        };
        thread.addEventListener("error", (event) => failed(event.message));
        thread.addEventListener("close", () => failed("its thread ended"));
        thread.postMessage(asked);
      }),
    (thread) => Effect.sync(() => thread.terminate())
  );

const tablesDir = (): string => join(cawcoHomeDir(), "baselines");

/** The table of the folder `folder` that is kept between workspaces. */
const tableOf = (folder: string): string =>
  join(
    tablesDir(),
    createHash("sha256").update(nameBytes(folder)).digest("hex")
  );

/** The table `from` at `to` too, with nothing copied where the disk can: neither is ever changed in place. */
export const sameTable = (from: string, to: string): Promise<void> =>
  link(from, to).catch(() => copyFile(from, to, constants.COPYFILE_FICLONE));

/** What a workspace's baseline doesn't know of its folder, since the time was up or it could not be read: how many files, or, `isCut`, whole folders of it, and nobody knows how many. */
export interface Unread {
  files: number;
  isCut: boolean;
}

/** The last pass over a folder that a start waited for: the baseline it made, for those that asked before it had ended. */
interface Last {
  baseline: string;
  endedAt: number;
  left: string;
  unread: Unread | undefined;
}
const lasts = new Map<string, Last>();
/** One pass that a start waits for at a time, per folder, and its table put there. */
const turns = makeKeyedLock<string>();

/**
 * What the folder `folder` has now, but for the paths `left` that no
 * workspace's work carries, as the baseline at `into`: before the work it is
 * for can write anything. It takes no longer than `within` milliseconds.
 * Answers what it doesn't know for that; undefined when it is whole.
 */
export const takeBaseline = (
  folder: string,
  into: string,
  left: readonly string[],
  within: number = BASELINE_MS
): Promise<Unread | undefined> => {
  const asked = performance.now();
  const about = JSON.stringify(left);
  return turns.run(folder, async () => {
    const last = lasts.get(folder);
    if (last && last.endedAt > asked && last.left === about) {
      const isThere = await sameTable(last.baseline, into).then(
        () => true,
        // That workspace is gone again.
        () => false
      );
      if (isThere) {
        return last.unread;
      }
    }
    const unread = await takeNow({ folder, from: [], into, left, within });
    lasts.set(folder, {
      baseline: into,
      endedAt: performance.now(),
      left: about,
      unread,
    });
    return unread;
  });
};

const takeNow = async (ask: PassAsk): Promise<Unread | undefined> => {
  const { folder, into, left } = ask;
  const table = tableOf(folder);
  const making = temporaryFor(table);
  try {
    await makeFolder(tablesDir());
    await cleared();
    // The promise edge of the pass.
    const said = await runPromise(
      passed({ ask: { ...ask, from: [table], into: making }, isLeast: false })
    );
    if (said.isChanged) {
      await sameTable(making, into);
      await putAt(making, table, said);
    } else {
      await sameTable(table, into);
    }
    logged(folder, said);
    if (!(said.isCut || said.late > 0)) {
      return;
    }
    readOn(folder, left, into).catch((error: unknown) =>
      console.warn(
        `[workspace] ${folder} was not read to its end, so the next start there reads the rest: ${errorText(error)}`
      )
    );
    return { files: said.late, isCut: said.isCut };
  } catch (error) {
    console.warn(
      `[workspace] what ${folder} has could not be noted, so each file the work there changes is a conflict: ${errorText(error)}`
    );
    return { files: 0, isCut: true };
  } finally {
    await rm(making, { force: true });
  }
};

const logged = (folder: string, said: PassSaid): void => {
  const { looked, read, wrote } = said.tookMs;
  console.info(
    `[workspace] ${folder} noted as it is: ${said.entries} entries looked at in ${Math.round(looked)} ms, ${said.read} files (${said.bytes} bytes) read in ${Math.round(read)} ms, the table written in ${Math.round(wrote)} ms${said.isCut ? "; the time was up before all of it was looked at" : ""}${said.late > 0 ? `; ${said.late} files were not read in time` : ""}`
  );
};

/** The new table `making` as the folder's own at `table`. One that was cut while it looked says less than one before it. */
const putAt = async (
  making: string,
  table: string,
  { isCut }: PassSaid
): Promise<void> => {
  if (isCut) {
    await link(making, table).catch(() => undefined);
    return;
  }
  await placeStreamedFile(making, table);
};

/** The folders being read to their end, each until it is ({@link readOn}). */
const reading = new Map<string, Promise<void>>();

/** Which file is at `path`: a link made to it moves its ctime alone. */
const fileAt = async (path: string): Promise<string | undefined> => {
  const found = await lstat(path, { bigint: true }).catch(
    unlessGone(undefined)
  );
  return found && `${found.ino}:${found.mtimeNs}`;
};

/** The table of the folder `folder` made whole for the starts to come, with what nobody else asks of the machine: from the one it has and `begun`, what a start had time for. A start that put another there meanwhile looked at the folder later, so what was read is noted once more by that. */
const readOn = (
  folder: string,
  left: readonly string[],
  begun?: string
): Promise<void> => {
  const under =
    reading.get(folder) ??
    readThrough(folder, left, begun).finally(() => reading.delete(folder));
  reading.set(folder, under);
  return under;
};

/** The table of the folder `folder`, whole: for what no start waits for. */
export const wholeTable = async (
  folder: string,
  left: readonly string[]
): Promise<string> => {
  await makeFolder(tablesDir());
  await readOn(folder, left);
  return tableOf(folder);
};

const readThrough = async (
  folder: string,
  left: readonly string[],
  begun: string | undefined
): Promise<void> => {
  const table = tableOf(folder);
  const made: string[] = [];
  try {
    for (let isPlaced = false; !isPlaced;) {
      const before = await fileAt(table);
      const making = temporaryFor(table);
      made.push(making);
      const said = await runPromise(
        passed({
          ask: {
            folder,
            from: [table, ...(begun ? [begun] : []), ...made.slice(0, -1)],
            into: making,
            left,
            within: null,
          },
          isLeast: true,
        })
      );
      logged(folder, said);
      isPlaced =
        !said.isChanged ||
        (await turns.run(folder, async () => {
          if ((await fileAt(table)) !== before) {
            return false;
          }
          await placeStreamedFile(making, table);
          return true;
        }));
    }
  } finally {
    await Promise.all(made.map((path) => rm(path, { force: true })));
  }
};

/** The tables of folders that are gone, and what a pass of an agent that ended left. */
const cleared = async (): Promise<void> => {
  for (const name of await readdir(tablesDir())) {
    const path = join(tablesDir(), name);
    if (isStrayTemporary(name)) {
      await rm(path, { force: true });
    } else if (!name.startsWith(".")) {
      const folder = await folderOfTable(path);
      if (!(folder && (await lstat(folder).catch(unlessGone(undefined))))) {
        await rm(path, { force: true });
      }
    }
  }
};
