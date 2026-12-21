/**
 * What a conversation's own pane shows besides its conversation (tsk-710),
 * each read from the store that already keeps it:
 * - the preview: the session's panel frame (stores/previews.svelte.ts);
 * - what it made: its artifacts and attachments, as Files reads them
 *   (files/files.svelte.ts `followFiles`);
 * - whether its working folder holds anything its base does not, asked of
 *   its machine as the conversation opens and again each time a turn of it
 *   ends (`CONTROL_FOLDER_CHANGED`); what that is, Changes reads as it is
 *   shown (changes.svelte.ts);
 * - where its changes go: the pull and merge requests it opened, on its row
 *   (`pulls`), with their checks.
 */
import { detach } from "@cawco/core/detach";
import { CONTROL_FOLDER_CHANGED } from "@cawco/core/session/controls";
import type { SessionPull } from "@cawco/core/session-pulls";
import { SvelteMap } from "svelte/reactivity";
import { page } from "$app/state";
import { artifactsOf, attachmentsOf, followFiles } from "../files/files.svelte";
import { machineConnected, rowById } from "../stores/board.svelte";
import { machineControl } from "../stores/machines";
import { previewsStore } from "../stores/previews.svelte";
import { changesOf } from "./changes.svelte";
import { type ServedPane, servedPaneOf } from "./served-pane";

/** Whether each session's folder holds any change, as its machine last said; none before it did. */
const changedNow = new SvelteMap<string, boolean>();
/** Where each session stood when that was last asked. */
const changedAskedAt = new Map<string, string>();

/** Asks machine `machineId` whether session `instanceId`'s folder holds any change; one that can't say leaves what was said last. */
async function askChanged(
  instanceId: string,
  machineId: string,
  cwd: string
): Promise<void> {
  const answer = await machineControl(machineId, CONTROL_FOLDER_CHANGED, [cwd]);
  if (answer.kind === "answered" && answer.value !== null) {
    changedNow.set(instanceId, answer.value);
  }
}

/**
 * Keeps session `instanceId`'s pane read: whether it changed anything, as
 * the conversation opens and again each time a turn of it ends, and what it
 * made as Files keeps it. Called from an effect while the conversation
 * stands.
 */
export function followSide(instanceId: string): void {
  followFiles(instanceId);
  const row = rowById(instanceId);
  if (!(row?.machineId && row.cwd && machineConnected(row.machineId))) {
    return;
  }
  const at = `${row.cwd}|${String(row.turnEndedAt ?? "")}`;
  if (changedAskedAt.get(instanceId) === at) {
    return;
  }
  changedAskedAt.set(instanceId, at);
  detach(askChanged(instanceId, row.machineId, row.cwd), "ask for changes");
}

/**
 * What session `instanceId`'s pane holds, live: read while the component
 * that made it stands. Whether Changes and Files have anything is the page's
 * server read (served-pane.ts) until the pane's own read of each answers, so
 * the server, the page that hydrates it and the pane afterwards open it on
 * one answer.
 */
export function sideData(instanceId: () => string) {
  /** What the server's read said after the page was sent (`latePane`), whichever conversation it is of. */
  let late = $state.raw<ServedPane | null>(null);
  $effect(() => {
    let here = true;
    page.data.latePane?.then((pane) => {
      if (here) {
        late = pane;
      }
    });
    return () => {
      here = false;
    };
  });
  const served = $derived(
    servedPaneOf(instanceId()) ??
      (late?.viewId === instanceId() ? late : undefined)
  );
  /** A page or artifact stands in its preview. */
  const preview = $derived(
    previewsStore.previews[instanceId()]?.state === "open"
  );
  /** Its folder holds a change: as Changes last read it, else as its machine last said. */
  const changed = $derived.by(() => {
    const change = changesOf(instanceId())?.change;
    return change
      ? change.repo !== true || change.files.length > 0
      : changedNow.get(instanceId());
  });
  /** The pull and merge requests it opened, newest first. */
  const pulls = $derived<SessionPull[]>(
    [...(rowById(instanceId())?.pulls ?? [])].sort(
      (a, b) => b.ownedAt - a.ownedAt
    )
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
    get pulls() {
      return pulls;
    },
    get made() {
      return made;
    },
    /** Changes has anything to show: files changed, or a request they go to. */
    get hasChanges() {
      return (changed ?? served?.changes === true) || pulls.length > 0;
    },
    /** It made an artifact: what opens its pane by itself (side-state.svelte.ts `paneStandOf`). */
    get hasArtifacts() {
      const artifacts = artifactsOf(instanceId())?.list;
      return artifacts ? artifacts.length > 0 : served?.artifacts === true;
    },
    /** Files has anything to show: what it made, or what its conversation carried. */
    get hasFiles() {
      return made === null ? served?.files === true : made > 0;
    },
  };
}

export type SideData = ReturnType<typeof sideData>;
