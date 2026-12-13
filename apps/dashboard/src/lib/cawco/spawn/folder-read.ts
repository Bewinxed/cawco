/**
 * What a machine says of a folder, asked once for everyone who wants it now
 * (the location popover, the form's reading line, its Start): an answer
 * stands a few seconds, then the machine is asked again.
 */

import { detach } from "@cawco/core/detach";
import { machinePath } from "@cawco/core/machine-path";
import type { FsEntry } from "@cawco/core/protocol";
import { spawnWords } from "@cawco/core/words/spawn";
import { didntAnswer } from "../hub/control";
import { foundCheckoutAt } from "../projects";
import { boardStore } from "../stores/board.svelte";
import { machineFs } from "../stores/machines";
import { projectsStore } from "../stores/projects.svelte";
import { TRY_AGAIN } from "../unanswered";

export const machineOf = (id: string | null | undefined) =>
  boardStore.machines.find((row) => row.machineId === id);
export const hostOf = (id: string): string => machineOf(id)?.hostname ?? id;
const HOME = /^\/(home|Users)\/[^/]+(?=\/|$)/u;
const TRAILING = /(?<=.)\/+$/u;
export const tilde = (path: string): string => path.replace(HOME, "~");

export type FolderRead =
  | { kind: "listed"; entries: FsEntry[] }
  | { kind: "missing" | "unreadable" }
  /** The machine did not answer in time, in its sentence. */
  | { kind: "unanswered"; words: string };

/** How long an answer is the answer (ms): long enough for every reader of one pick. */
const FRESH_MS = 5000;
const reads = new Map<string, Promise<FolderRead>>();

/** What `machineId` says of the folder at `path` (absolute, or under `~`). */
export function readFolder(machineId: string, path: string) {
  const folder = path.trim().replace(TRAILING, "") || "~";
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
    (cause: unknown): FolderRead => ({
      kind: String(cause).includes("ENOENT:") ? "missing" : "unreadable",
    })
  );
  reads.set(key, read);
  const forget = () => reads.get(key) === read && reads.delete(key);
  detach(
    read.then(() => setTimeout(forget, FRESH_MS)),
    "readFolder"
  );
  return read;
}

/**
 * Why a start in `path` on `machineId` is refused there, as `read` says the
 * folder is; "" when it goes. A missing folder is made, unless a project's
 * checkout stood there (core `holdingCheckout`): that is never made again.
 */
export function folderRefusal(
  machineId: string,
  path: string,
  read: FolderRead
) {
  const row = machineOf(machineId);
  const host = row?.hostname ?? machineId;
  if (read.kind === "unanswered") {
    return read.words;
  }
  if (read.kind === "unreadable") {
    return spawnWords.form.dirUnreadable(host);
  }
  if (read.kind === "listed") {
    return "";
  }
  try {
    const at = machinePath(row?.home, path, host);
    const gone = foundCheckoutAt(projectsStore.projects, machineId, at);
    return gone ? spawnWords.form.placeMissing(host) : "";
  } catch {
    return "";
  }
}
