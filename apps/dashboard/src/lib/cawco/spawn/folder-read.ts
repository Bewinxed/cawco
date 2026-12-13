/**
 * What a machine says of a folder, asked once for everyone who wants it
 * now: the location popover's outcome line, the New Session form's reading
 * line and its Start, which waits for the same answer before anything goes.
 * An answer stands a few seconds; asked after, the machine is asked again.
 */

import { detach } from "@cawco/core/detach";
import { machinePath } from "@cawco/core/machine-path";
import type { FsEntry } from "@cawco/core/protocol";
import { unhandled } from "@cawco/core/unhandled";
import { spawnWords } from "@cawco/core/words/spawn";
import { didntAnswer } from "../hub/control";
import { foundCheckoutAt } from "../projects";
import { boardStore } from "../stores/board.svelte";
import { machineFs } from "../stores/machines";
import { projectsStore } from "../stores/projects.svelte";
import { TRY_AGAIN } from "../unanswered";

export type FolderRead =
  | { kind: "listed"; entries: FsEntry[] }
  | { kind: "missing" }
  /** The machine did not answer in time: what that leaves unknown, in its sentence. */
  | { kind: "unanswered"; words: string }
  | { kind: "unreadable" };

/** How long an answer is the answer (ms): long enough for every reader of one pick. */
const FRESH_MS = 5000;

const reads = new Map<string, Promise<FolderRead>>();

/** `path` as the machine is asked it: trimmed, without a trailing slash, `~` when it names none. */
const TRAILING = /(?<=.)\/+$/u;
const folderNamed = (path: string): string =>
  path.trim().replace(TRAILING, "") || "~";

/** What `machineId` says of the folder at `path` (absolute, or under `~`). */
export function readFolder(
  machineId: string,
  path: string
): Promise<FolderRead> {
  const folder = folderNamed(path);
  const key = `${machineId}\u0000${folder}`;
  const kept = reads.get(key);
  if (kept) {
    return kept;
  }
  const read = machineFs(machineId, "list", folder).then(
    (answer): FolderRead =>
      answer.kind === "answered"
        ? { kind: "listed", entries: answer.value }
        : {
            kind: "unanswered",
            words: didntAnswer(machineId, answer, {
              outcome: spawnWords.form.folderUnknown,
              again: TRY_AGAIN,
            }),
          },
    (cause: unknown): FolderRead =>
      cause instanceof Error && cause.message.startsWith("ENOENT:")
        ? { kind: "missing" }
        : { kind: "unreadable" }
  );
  reads.set(key, read);
  detach(
    read.then(() => {
      setTimeout(() => {
        if (reads.get(key) === read) {
          reads.delete(key);
        }
      }, FRESH_MS);
    }),
    "readFolder"
  );
  return read;
}

/**
 * Why a start on `machineId` in `path`, as `read` says the folder, is
 * refused there, in the words the form's line says it in; "" when it goes.
 * A missing folder is made, unless it is a project checkout's that has
 * stood there (core `holdingCheckout`), which is never made again.
 */
export function folderRefusal(
  machineId: string,
  path: string,
  read: FolderRead
): string {
  const row = boardStore.machines.find((one) => one.machineId === machineId);
  const host = row?.hostname ?? machineId;
  switch (read.kind) {
    case "listed":
      return "";
    case "missing":
      try {
        return foundCheckoutAt(
          projectsStore.projects,
          machineId,
          machinePath(row?.home, path, host)
        )
          ? spawnWords.form.placeMissing(host)
          : "";
      } catch {
        return "";
      }
    case "unanswered":
      return read.words;
    case "unreadable":
      return spawnWords.form.dirUnreadable(host);
    default:
      return unhandled("folder", read);
  }
}
