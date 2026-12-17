/**
 * A session's changes as its pane shows them (its Changes): its working
 * folder's whole change in one read of the hub, each file with its patch,
 * and the files the person marked viewed (hub routes/session-changes.ts),
 * read as Changes is shown and again each time a turn of the session ends.
 * The marks are the hub's, so a mark made on one screen shows on every other
 * as it is made (`changes.viewed`).
 */
import { detach } from "@cawco/core/detach";
import {
  CONTROL_FOLDER_FILE_SIDES,
  type FolderChangedFile,
  type FolderFileSides,
  type FolderPatch,
  type SessionChanges,
} from "@cawco/core/session/controls";
import { machineFaultWords } from "@cawco/core/words/machine-names";
import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import { failureWords, hubData, hubDone } from "#lib/platform/hub-read.js";
import { answeredOr } from "../hub/control";
import type { FrameOf } from "../hub/frames";
import { machineConnected, machineName, rowById } from "../stores/board.svelte";
import { machineControl } from "../stores/machines";

/** A session's changes as last read: kept while they are read again. */
interface ChangesRead {
  /** What the folder holds against its base; null before the first answer. */
  change: FolderPatch | null;
  /** Why the last read came back with nothing, in words; null once one answered. */
  failed: string | null;
  reading: boolean;
}

const reads = new SvelteMap<string, ChangesRead>();
/** Each session's files marked viewed, by path, with the digest each was viewed at. */
const marks = new SvelteMap<string, SvelteMap<string, string>>();
/** Where each session stood when its changes were last asked for. */
const askedAt = new Map<string, string>();

/** Session `instanceId`'s changes as last read (undefined: never asked). */
export const changesOf = (instanceId: string): ChangesRead | undefined =>
  reads.get(instanceId);

async function read(instanceId: string): Promise<void> {
  const was = reads.get(instanceId);
  reads.set(instanceId, {
    change: was?.change ?? null,
    failed: was?.failed ?? null,
    reading: true,
  });
  try {
    const answer: SessionChanges = await hubData(
      hub.api.instances({ id: instanceId }).changes.get()
    );
    marks.set(instanceId, new SvelteMap(Object.entries(answer.viewed)));
    reads.set(instanceId, {
      change: answer.change,
      failed: null,
      reading: false,
    });
  } catch (error) {
    reads.set(instanceId, {
      change: was?.change ?? null,
      failed: failureWords(error),
      reading: false,
    });
  }
}

/**
 * Keeps session `instanceId`'s changes read: as Changes is shown, again each
 * time a turn of it ends, and once its machine is back when it was away.
 * Called from an effect while Changes is on show.
 */
export function followChanges(instanceId: string): void {
  const row = rowById(instanceId);
  if (!(row?.machineId && row.cwd)) {
    return;
  }
  const { machineId } = row;
  if (!machineConnected(machineId)) {
    untrack(() => {
      if (!reads.get(instanceId)?.change) {
        reads.set(instanceId, {
          change: null,
          failed: machineFaultWords(machineName(machineId), "offline"),
          reading: false,
        });
      }
    });
    return;
  }
  const at = `${row.cwd}|${String(row.turnEndedAt ?? "")}`;
  if (askedAt.get(instanceId) === at) {
    return;
  }
  askedAt.set(instanceId, at);
  untrack(() => detach(read(instanceId), "read changes"));
}

/** Reads session `instanceId`'s changes again: the person's own Try again. */
export const rereadChanges = (instanceId: string): Promise<void> =>
  read(instanceId);

/** Whether `file` of session `instanceId`'s changes is viewed as it stands now: one changed since it was marked is not. */
export const isViewed = (
  instanceId: string,
  { path, digest }: Pick<FolderChangedFile, "digest" | "path">
): boolean => marks.get(instanceId)?.get(path) === digest;

/** A file's mark moved: `digest` it is viewed at, or null once it is not. */
function setMark(instanceId: string, path: string, digest: string | null) {
  const held = marks.get(instanceId);
  if (digest === null) {
    held?.delete(path);
  } else {
    held?.set(path, digest);
  }
}

/** The hub says a mark was made, here or on another screen. */
export function takeChangesViewed({
  sessionId,
  path,
  digest,
}: FrameOf<"changes.viewed">): void {
  setMark(sessionId, path, digest);
}

/**
 * Marks `file` of session `instanceId`'s changes viewed, or not: shown at
 * once, and put back as it was when the hub could not keep it.
 */
export async function markViewed(
  instanceId: string,
  { path, digest }: Pick<FolderChangedFile, "digest" | "path">,
  viewed: boolean
): Promise<void> {
  const was = marks.get(instanceId)?.get(path) ?? null;
  const now = viewed ? digest : null;
  setMark(instanceId, path, now);
  try {
    await hubDone(
      hub.api.instances({ id: instanceId }).viewed.put({ path, digest: now })
    );
  } catch (error) {
    setMark(instanceId, path, was);
    throw error;
  }
}

/** File `file`'s whole text at the base and in the working tree, for the lines its patch leaves out. */
export async function fileSides(
  instanceId: string,
  file: Pick<FolderChangedFile, "from" | "path">
): Promise<FolderFileSides> {
  const row = rowById(instanceId);
  const change = reads.get(instanceId)?.change;
  if (!(row && change?.repo === true)) {
    throw new Error("The folder's changes are not read yet.");
  }
  return answeredOr(
    row.machineId,
    await machineControl(row.machineId, CONTROL_FOLDER_FILE_SIDES, [
      row.cwd,
      change.base,
      file.path,
      file.from ?? null,
    ])
  );
}
