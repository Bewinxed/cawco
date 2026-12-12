/**
 * What a conversation's own pane shows besides its conversation (tsk-710),
 * each read from the store that already keeps it:
 * - the preview: the session's panel frame (stores/previews.svelte.ts);
 * - what it made: its artifacts and attachments, as Files reads them
 *   (files/files.svelte.ts `followFiles`);
 * - its changes: what its working folder holds that its base does not,
 *   read on its machine (`CONTROL_FOLDER_CHANGES`, one file's two sides
 *   `CONTROL_FOLDER_FILE_SIDES`), again each time a turn of it ends;
 * - where they go: the pull and merge requests it opened, on its row
 *   (`pulls`), with their checks;
 * - its plan (stores/plans.svelte.ts);
 * - its delegates and the sessions it started (stores/delegates.svelte.ts
 *   `trayOf`).
 */
import { detach } from "@cawco/core/detach";
import {
  CONTROL_FOLDER_CHANGES,
  CONTROL_FOLDER_FILE_SIDES,
  type FolderChangedFile,
  type FolderChanges,
  type FolderFileSides,
} from "@cawco/core/session/controls";
import type { SessionPull } from "@cawco/core/session-pulls";
import { SvelteMap } from "svelte/reactivity";
import { failureWords } from "#lib/platform/hub-read.js";
import { artifactsOf, attachmentsOf, followFiles } from "../files/files.svelte";
import { didntAnswer } from "../hub/control";
import { planShows } from "../plan";
import { rowById } from "../stores/board.svelte";
import { delegatesStore, type TrayChild } from "../stores/delegates.svelte";
import { machineControl } from "../stores/machines";
import { plansStore } from "../stores/plans.svelte";
import { previewsStore } from "../stores/previews.svelte";
import { TRY_AGAIN } from "../unanswered";

/** A session's changes as last read: kept while it is read again. */
export interface ChangesRead {
  /** Why the last read came back with nothing, in words; null once one answered. */
  failed: string | null;
  /** What the folder holds against its base; null before the first answer. */
  read: FolderChanges | null;
  reading: boolean;
}

const changeReads = new SvelteMap<string, ChangesRead>();
/** When a read of a session's changes that went unanswered is asked again. */
const AGAIN_AT_TURN = "It's asked again when its turn ends.";
/** Where each session stood when its changes were last asked for. */
const changesAskedAt = new Map<string, string>();

async function readChanges(
  instanceId: string,
  machineId: string,
  cwd: string
): Promise<void> {
  const was = changeReads.get(instanceId);
  changeReads.set(instanceId, {
    read: was?.read ?? null,
    failed: was?.failed ?? null,
    reading: true,
  });
  try {
    const answer = await machineControl(machineId, CONTROL_FOLDER_CHANGES, [
      cwd,
    ]);
    changeReads.set(
      instanceId,
      answer.kind === "answered"
        ? { read: answer.value, failed: null, reading: false }
        : {
            read: was?.read ?? null,
            failed: didntAnswer(machineId, answer, {
              again: AGAIN_AT_TURN,
            }),
            reading: false,
          }
    );
  } catch (error) {
    changeReads.set(instanceId, {
      read: was?.read ?? null,
      failed: failureWords(error),
      reading: false,
    });
  }
}

/**
 * Keeps session `instanceId`'s pane read: its changes as it opens and again
 * each time a turn of it ends, and what it made as Files keeps it. Called
 * from an effect while the pane stands.
 */
export function followSide(instanceId: string): void {
  followFiles(instanceId);
  const row = rowById(instanceId);
  if (!(row?.machineId && row.cwd)) {
    return;
  }
  const at = `${row.cwd}|${String(row.turnEndedAt ?? "")}`;
  if (changesAskedAt.get(instanceId) === at) {
    return;
  }
  changesAskedAt.set(instanceId, at);
  detach(readChanges(instanceId, row.machineId, row.cwd), "read changes");
}

/**
 * The changed file whose diff fills each conversation's Changes, by its
 * path: kept while the person moves between the pane's tabs.
 */
export const changesOpen = new SvelteMap<string, string>();

/** One changed file's two sides, read when its diff is opened; cached by the base and the read it came from. */
const sideReads = new Map<string, Promise<FolderFileSides>>();

/** File `file`'s text at the base and in the working tree, of session `instanceId`'s folder. */
export function fileSides(
  instanceId: string,
  file: FolderChangedFile
): Promise<FolderFileSides> {
  const row = rowById(instanceId);
  const read = changeReads.get(instanceId)?.read;
  if (!(row && read?.repo === true)) {
    return Promise.reject(new Error("The folder's changes are not read yet."));
  }
  const key = `${instanceId}|${changesAskedAt.get(instanceId)}|${read.base}|${file.path}`;
  const held = sideReads.get(key);
  if (held) {
    return held;
  }
  const asked = machineControl(row.machineId, CONTROL_FOLDER_FILE_SIDES, [
    row.cwd,
    read.base,
    file.path,
    file.from ?? null,
  ]).then((answer) => {
    if (answer.kind === "answered") {
      return answer.value;
    }
    throw new Error(didntAnswer(row.machineId, answer, { again: TRY_AGAIN }));
  });
  asked.catch(() => sideReads.delete(key));
  sideReads.set(key, asked);
  return asked;
}

/** What session `instanceId`'s pane holds, live: read while the component that made it stands. */
export function sideData(instanceId: () => string) {
  /** A page or artifact stands in its preview. */
  const preview = $derived(
    previewsStore.previews[instanceId()]?.state === "open"
  );
  const changes = $derived<ChangesRead | undefined>(
    changeReads.get(instanceId())
  );
  /** The files changed, once read. */
  const files = $derived<FolderChangedFile[]>(
    changes?.read?.repo === true ? changes.read.files : []
  );
  /** The pull and merge requests it opened, newest first. */
  const pulls = $derived<SessionPull[]>(
    [...(rowById(instanceId())?.pulls ?? [])].sort(
      (a, b) => b.ownedAt - a.ownedAt
    )
  );
  const plan = $derived(plansStore.planOf(instanceId()));
  const planned = $derived(planShows(plan));
  /** Its delegates and the sessions it started, oldest first. */
  const delegates = $derived<TrayChild[]>(
    delegatesStore.trayOf(instanceId()).filter((child) => !child.pull)
  );
  /** How many artifacts and attachments it has, once both are read; null before. */
  const made = $derived.by(() => {
    const artifacts = artifactsOf(instanceId())?.list;
    const attachments = attachmentsOf(instanceId())?.list;
    return artifacts && attachments
      ? artifacts.length + attachments.length
      : null;
  });
  return {
    get preview() {
      return preview;
    },
    get changes() {
      return changes;
    },
    get files() {
      return files;
    },
    get pulls() {
      return pulls;
    },
    get plan() {
      return plan;
    },
    get planShows() {
      return planned;
    },
    get delegates() {
      return delegates;
    },
    get made() {
      return made;
    },
    /** Changes has anything to show: files changed, or a request they go to. */
    get hasChanges() {
      return files.length > 0 || pulls.length > 0;
    },
    /** Session has anything to show: what it made, its plan, its delegates. */
    get hasSession() {
      return (made ?? 0) > 0 || planned || delegates.length > 0;
    },
  };
}

export type SideData = ReturnType<typeof sideData>;
