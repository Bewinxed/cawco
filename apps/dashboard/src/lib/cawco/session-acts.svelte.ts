/**
 * What a person asked of one session, said on that session's own rows until
 * the system answers (DESIGN.md, The Stay In Context Rule). Keyed by the id a
 * row names its session by (the instance id, or a stored transcript's session
 * id), so every list that draws the session says the same thing:
 *
 * - `pending`: the word for what is on its way ("Archiving…"), set at the ask
 *   and cleared on the answer, never on the hope. A stop has none: the hub's
 *   `stopping` status says it, on every client ({@link isStopping});
 * - `fault`: why it did not go, with the way on (RowFault under the row).
 *
 * Nothing here throws: a failure is the fault on the row.
 */
import type { NeutralSessionInfo } from "@cawco/core/session-messages";
import { SvelteMap } from "svelte/reactivity";
import { failureWords as messageOf } from "#lib/platform/hub-read.js";
import { STOP_REFUSED_LABEL } from "./activity";
import { answeredOr } from "./hub/control";
import { instanceForSession } from "./links";
import { boardStore, isStale } from "./stores/board.svelte";
import { machineControl } from "./stores/machines";
import { renameInstance, stopSession } from "./stores/row-acts.svelte";

export interface RowFaultState {
  again?: () => unknown;
  againLabel?: string;
  reason: string;
}

export interface SessionAct {
  fault?: RowFaultState;
  pending?: string;
}

const acts = new SvelteMap<string, SessionAct>();

/**
 * What is said on `id`'s rows now. A stop its machine refused is the hub's to
 * say, on every client and after a reload (core `InstanceRow.stopRefusal`),
 * over what this page's own ask came to.
 */
export function sessionAct(id: string): SessionAct | undefined {
  const act = acts.get(id);
  const row = boardStore.instanceIndex.byId.get(id);
  // A machine away says nothing now: its last word on the stop is not current.
  const refused = row && !isStale(row) ? row.stopRefusal : undefined;
  return refused
    ? {
        ...act,
        fault: {
          reason: `${STOP_REFUSED_LABEL}. ${refused}`,
          again: () => stopOnRow(id),
        },
      }
    : act;
}

function put(id: string, change: Partial<SessionAct>): void {
  const next: SessionAct = Object.fromEntries(
    Object.entries({ ...acts.get(id), ...change }).filter(
      ([, value]) => value !== undefined
    )
  );
  if (Object.keys(next).length === 0) {
    acts.delete(id);
  } else {
    acts.set(id, next);
  }
}

/** Says `fault` under `id`'s rows; undefined takes it away. */
export function faultOn(id: string, fault: RowFaultState | undefined): void {
  put(id, { fault });
}

/** Says `pending` on `id`'s rows while something runs elsewhere; undefined ends it. */
export function pendingOn(id: string, pending: string | undefined): void {
  put(id, pending ? { pending, fault: undefined } : { pending });
}

/**
 * Runs `work` for the session `id`, saying `pending` on its rows until it
 * answers. A refusal stays on the rows as a fault with `again` beside it.
 * Resolves whether it went; never throws.
 */
export async function onRow(
  id: string,
  pending: string,
  work: () => Promise<unknown>,
  again?: () => unknown
): Promise<boolean> {
  put(id, { pending, fault: undefined });
  try {
    await work();
    return true;
  } catch (error) {
    put(id, { fault: { reason: messageOf(error), again } });
    return false;
  } finally {
    put(id, { pending: undefined });
  }
}

/**
 * Stops a running session. Its rows say "Stopping…" from the hub's own
 * status (`stopping`, published the moment the stop is recorded, on every
 * client) and "Stopped" once its machine confirms; this only puts a refusal
 * under them, with the hub's words and Try again (an away machine's "Stop is
 * recorded, but the machine is offline" among them).
 */
export function stopOnRow(instanceId: string): void {
  put(instanceId, { fault: undefined });
  stopSession(instanceId).catch((error: unknown) => {
    put(instanceId, {
      fault: {
        reason: messageOf(error),
        again: () => stopOnRow(instanceId),
      },
    });
  });
}

/** Which session a row renames: one the hub keeps, or a transcript only its machine has. */
export type RenameTarget =
  { instanceId: string } | { info: NeutralSessionInfo; machineId: string };

/**
 * The owner's name for a session. One the hub keeps is named there, the one
 * place every listing reads; a transcript the hub never ran is named in the
 * transcript itself, on its machine. Throws the refusal, in its words.
 */
export async function renameSession(
  target: RenameTarget,
  title: string
): Promise<void> {
  if ("instanceId" in target) {
    await renameInstance(target.instanceId, title);
    return;
  }
  const { info, machineId } = target;
  const row = instanceForSession(boardStore.instanceIndex, info.sessionId, {
    machineId,
    cwd: info.cwd,
  });
  if (row) {
    await renameInstance(row.id, title);
    return;
  }
  const renamed = await machineControl(
    machineId,
    "renameSession",
    [info.sessionId, title, { dir: info.cwd || undefined }],
    info.harness
  );
  answeredOr(machineId, renamed, "whether it was renamed is not known");
}
