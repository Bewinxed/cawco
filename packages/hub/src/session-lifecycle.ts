/** Stored decisions own lifetime; connection-local work is only delivery. */
import { backoffWait } from "@cawco/core/backoff";
import { traitsOf } from "@cawco/core/harness/traits";
import {
  deletesSession,
  type InstanceRow,
  type SessionCustody,
  type SessionEndIntent,
  type StopPayload,
} from "@cawco/core/protocol";
import type { DbShape } from "./db";
import { DeletionWaits } from "./gone-stores";

interface Snapshot {
  attached: string[];
  custody: SessionCustody;
}

type OwnedRow = ReturnType<DbShape["sessionOwnership"]>[number];

/** A held session's restore asked again while its machine has not attached it. */
const RESTORES = { firstMs: 1000, mostMs: 30_000 };

/**
 * How many failed tries of a transcript's deletion in a row before it is
 * said to the person: the retries back off 30 s, 1, 2, 4 min (db
 * `noteEndFailure`), so a harness CLI an update holds away for a minute is
 * waited out unsaid, and one that keeps refusing is said within about
 * seven minutes. Our call.
 */
const DELETE_TOLD_AFTER = 4;

export const createSessionLifecycle = (ports: {
  db: DbShape;
  send: (machineId: string, payload: StopPayload) => boolean;
  restore: (row: InstanceRow) => void;
  /** Every conversation of `row` deleted on its machine; throws why, while any is not. */
  deleteTranscript: (row: OwnedRow) => Promise<void>;
  /**
   * A transcript's deletion that has failed {@link DELETE_TOLD_AFTER} times
   * in a row, or that waits on files the machine can't read now
   * ({@link DeletionWaits}), from its first try, as nothing else says they
   * are still there: said to the person (gone-stores.ts, a notice in Needs
   * you), once while it stands.
   */
  deleteFailing: (row: InstanceRow, error: Error, attempts: number) => void;
  /** That deletion landed: what was said of it goes. */
  deleteDone: (id: string) => void;
  /**
   * The session took a delete as its end: from here nothing the hub serves
   * shows its conversation, though its row stays until its machine confirms.
   */
  deleteBegun: (id: string) => void;
  /** Its end is confirmed, by its machine's word (`confirm`) or by a custody reading taken after its stop (`reconcile`): `row` as it stood before, and the process that ended, as its stop named it. */
  confirmed: (row: OwnedRow, processGeneration: string) => void;
  /** The rows this reconcile read (db `ownedToReconcile`): the machine's removed opencode sessions among them are recovered. */
  recoverRemoved: (
    machineId: string,
    rows: ReturnType<DbShape["sessionOwnership"]>
  ) => void;
  changed: (machineId: string, removed?: string) => void;
  refresh: (machineId: string) => void;
}) => {
  const snapshots = new Map<string, Snapshot>();
  const attaching = new Map<string, { at: number; attempts: number }>();
  const deleting = new Set<string>();
  const issued = new Map<string, { generation: string; sequence: number }>();
  const delivering = new Map<string, string>();
  const requests = new Map<string, { id: string; generation: string }>();
  const unavailable = new Set<string>();
  const preservedUnattached = new Set<string>();
  /** The process each session's machine last said is gone, by session: a sleep, a death, a start it refused. */
  const saidGone = new Map<string, string>();
  let sequence = 0;
  const generation = (row: OwnedRow) => JSON.stringify([row.id, row.spawnedAt]);

  const finishTranscript = (row: OwnedRow) => {
    if (
      deleting.has(row.id) ||
      (row.endRetryAt && row.endRetryAt.getTime() > Date.now())
    ) {
      return;
    }
    deleting.add(row.id);
    ports
      .deleteTranscript(row)
      .then(() => {
        const current = ports.db.ownedInstance(row.id, row.machineId);
        if (
          current?.endIntent === "delete-transcript" &&
          current.endConfirmedAt &&
          generation(current) === generation(row)
        ) {
          ports.db.finishTranscriptDelete(row.id);
          ports.deleteDone(row.id);
          ports.changed(row.machineId, row.id);
        }
      })
      .catch((failure: unknown) => {
        const error =
          failure instanceof Error ? failure : new Error(String(failure));
        ports.db.noteEndFailure(row.id, error.message);
        // Stored and retried (the row's end intent, its attempts and next
        // try), so a hub restart or a machine away for a day only delays
        // it; past a few tries it is said, as no deletion is quietly owed.
        const attempts = ports.db.ownedInstance(row.id)?.endAttempts ?? 0;
        if (attempts >= DELETE_TOLD_AFTER || error instanceof DeletionWaits) {
          ports.deleteFailing(row, error, attempts);
        }
        ports.changed(row.machineId);
      })
      .finally(() => deleting.delete(row.id));
  };

  /** The conversations of `rows`, its machine's sessions, that the stop of `row` leaves be, where one server holds them all. */
  const claimedBeside = (
    row: OwnedRow,
    rows: readonly OwnedRow[]
  ): Pick<StopPayload, "claimedSessionIds"> => {
    if (traitsOf(row.harness).custody !== "server") {
      return {};
    }
    const snapshot = snapshots.get(row.machineId);
    const up = new Set([
      ...(snapshot?.attached ?? []),
      ...((snapshot?.custody.state === "available" &&
        snapshot.custody.pending) ||
        []),
      ...attaching.keys(),
    ]);
    const claimedSessionIds = rows.flatMap((owner) =>
      owner.id !== row.id &&
      traitsOf(owner.harness).custody === "server" &&
      owner.sessionId &&
      (!row.sessionId ||
        ["running", "starting"].includes(owner.status) ||
        up.has(owner.id))
        ? [owner.sessionId]
        : []
    );
    return { claimedSessionIds };
  };

  /** What stops of `row` ended unread, for a server that keeps what waits in its sessions ({@link StopPayload.unread}). */
  const unreadIn = (row: OwnedRow): Pick<StopPayload, "unread"> => {
    if (traitsOf(row.harness).custody !== "server") {
      return {};
    }
    const unread = ports.db
      .sendsIn(row.id, ["pending", "failed", "cancelled", "replaced"])
      .flatMap((send) => (send.endedByStop && !send.readAt ? [send.uuid] : []));
    return unread.length > 0 ? { unread } : {};
  };

  /**
   * `row`'s stop sent to its machine, once for each request that waits on it.
   * `rows`: its machine's sessions ({@link claimedBeside}).
   */
  const sendStop = (row: OwnedRow, rows: readonly OwnedRow[]): void => {
    const waiting = [...requests].flatMap(([requestId, request]) =>
      request.id === row.id && request.generation === generation(row)
        ? [requestId]
        : []
    );
    for (const requestId of waiting.length > 0 ? waiting : [undefined]) {
      sequence += 1;
      const delivered = ports.send(row.machineId, {
        ...(requestId ? { requestId } : {}),
        stopSequence: sequence,
        instanceId: row.id,
        processGeneration: generation(row),
        harness: row.harness,
        ...(row.sessionId ? { sessionId: row.sessionId } : {}),
        cwd: row.cwd,
        ...claimedBeside(row, rows),
        ...unreadIn(row),
        discard: row.endIntent === "discard" && row.status !== "discarded",
        ...(deletesSession(row.endIntent) ? { forget: true as const } : {}),
      });
      if (delivered) {
        issued.set(row.id, { generation: generation(row), sequence });
        delivering.set(row.id, generation(row));
      }
    }
  };

  /**
   * Whether `row`'s stop can go to a machine that cannot read its custody.
   * Its machine looks at each of its keepers as it ends the session's process
   * and answers that it could not when one is there and does not answer
   * (agent session.ts `endHeld`), so it needs no reading before it. An
   * opencode session that never named its conversation is found by the ones
   * other sessions hold, which only a reading says.
   */
  const stopsUnread = (row: OwnedRow): boolean =>
    row.sessionId !== null || traitsOf(row.harness).custody !== "server";

  /** The stops owed on a machine that cannot read its custody, sent ({@link stopsUnread}). Nothing else is decided without a reading. */
  const sendStopsUnread = (
    machineId: string,
    attached: readonly string[]
  ): void => {
    const rows = ports.db.ownedToReconcile(machineId, attached);
    for (const row of rows) {
      if (
        row.endIntent &&
        !row.endConfirmedAt &&
        !row.machineRemoved &&
        delivering.get(row.id) !== generation(row) &&
        stopsUnread(row)
      ) {
        sendStop(row, rows);
      }
    }
  };

  const reconcile = (
    machineId: string,
    fresh?: Snapshot,
    confirmAbsent = true
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: total keep/end decision table reads current durable rows on every run, with positive custody required for absence
  ): void => {
    if (fresh) {
      snapshots.set(machineId, fresh);
    }
    const snapshot = snapshots.get(machineId);
    if (snapshot?.custody.state !== "available") {
      if (snapshot) {
        sendStopsUnread(machineId, snapshot.attached);
      }
      return;
    }
    const held = new Set(snapshot.custody.instances);
    const attached = new Set(snapshot.attached);
    const pending = new Set(snapshot.custody.pending ?? []);
    // The rows this can act on, never the machine's every row: thousands of
    // ended sessions read whole, at every heartbeat and register, held the
    // hub's thread past its updater's 3 s probe (hub-restart-load, 2026-10-23).
    const rows = ports.db.ownedToReconcile(machineId, [
      ...held,
      ...attached,
      ...pending,
    ]);
    ports.recoverRemoved(machineId, rows);
    for (const row of rows) {
      if (row.machineRemoved) {
        continue;
      }
      if (row.endIntent) {
        attaching.delete(row.id);
        const sent = issued.get(row.id);
        const postStopRead =
          sent?.generation === generation(row) &&
          snapshot.custody.stopSequence !== undefined &&
          snapshot.custody.stopSequence >= sent.sequence;
        if (row.endConfirmedAt) {
          if (fresh && (held.has(row.id) || attached.has(row.id))) {
            ports.db.clearEndConfirmation(row.id);
            row.endConfirmedAt = null;
            issued.delete(row.id);
            delivering.delete(row.id);
          } else {
            if (row.endIntent === "delete-transcript") {
              finishTranscript(row);
            }
            continue;
          }
        }
        // Only a new machine reading can prove absence, never a cached one.
        if (
          fresh &&
          confirmAbsent &&
          postStopRead &&
          traitsOf(row.harness).custody !== "server" &&
          !held.has(row.id) &&
          !attached.has(row.id) &&
          !pending.has(row.id) &&
          (row.endIntent !== "discard" || row.status === "discarded")
        ) {
          ports.db.confirmInstanceEnd(row.id);
          ports.confirmed(row, generation(row));
          issued.delete(row.id);
          ports.changed(
            machineId,
            row.endIntent === "delete" ? row.id : undefined
          );
          if (row.endIntent === "delete-transcript") {
            finishTranscript(row);
          }
          continue;
        }
        if (delivering.get(row.id) === generation(row)) {
          continue;
        }
        sendStop(row, rows);
        continue;
      }
      issued.delete(row.id);
      delivering.delete(row.id);
      // A row the machine has a spawn or attach in flight for (`pending`) is
      // the machine's to finish: a restore sent into that window raced the
      // spawn it was reading.
      if (attached.has(row.id)) {
        attaching.delete(row.id);
      } else if (
        held.has(row.id) &&
        !pending.has(row.id) &&
        !unavailable.has(row.id) &&
        !preservedUnattached.has(row.id)
      ) {
        const prior = attaching.get(row.id);
        if (!prior || Date.now() >= prior.at) {
          const attempts = (prior?.attempts ?? 0) + 1;
          attaching.set(row.id, {
            attempts,
            // From 1 s, doubling to 30 s, while the machine holds its
            // process and has not attached it: the machine's own beat ends it.
            at: Date.now() + backoffWait(RESTORES, attempts),
          });
          ports.restore(row);
        }
      }
    }
  };

  const oweEndSession = (
    instanceId: string,
    intent: SessionEndIntent
  ): void => {
    const before = ports.db.ownedInstance(instanceId)?.endIntent;
    const row = ports.db.endInstance(instanceId, intent);
    // A new end (a delete of a stopped session) is owed its own stop, which
    // tells the machine what the end is (`forget`): the last stop's delivery
    // stands for the end it was sent for alone.
    if (row && row.endIntent !== before) {
      delivering.delete(instanceId);
      issued.delete(instanceId);
      if (deletesSession(row.endIntent)) {
        ports.deleteBegun(instanceId);
      }
    }
    if (row) {
      ports.changed(
        row.machineId,
        row.endIntent === "delete" && row.endConfirmedAt ? row.id : undefined
      );
      reconcile(row.machineId);
      ports.refresh(row.machineId);
    }
  };

  const endSession = (
    instanceId: string,
    intent: SessionEndIntent,
    requestId?: string
  ): void => {
    const owner = ports.db.ownedInstance(instanceId);
    if (requestId && !owner) {
      throw new Error(
        "This session is no longer recorded. Refresh, then retry."
      );
    }
    if (owner && requestId) {
      requests.set(requestId, {
        id: instanceId,
        generation: generation(owner),
      });
      delivering.delete(instanceId);
    }
    oweEndSession(instanceId, intent);
  };

  const confirm = (
    machineId: string,
    id: string,
    payload: {
      discard?: boolean;
      processGeneration?: string;
      ended?: {
        harness: string;
        sessionId?: string;
        resourcesClosed: boolean;
        reason?: string;
      };
    }
  ): boolean => {
    const row = ports.db.ownedInstance(id, machineId);
    if (
      !(row?.endIntent && payload.ended?.resourcesClosed) ||
      payload.ended.harness !== row.harness ||
      payload.processGeneration !== generation(row) ||
      (row.endIntent === "discard" &&
        row.status !== "discarded" &&
        !payload.discard)
    ) {
      return false;
    }
    if (
      traitsOf(row.harness).custody === "server" &&
      !(
        traitsOf(payload.ended?.harness).custody === "server" &&
        (payload.ended.sessionId === row.sessionId ||
          (!row.sessionId &&
            payload.ended.reason?.startsWith(
              `no unclaimed runner in ${row.cwd} at `
            ))) &&
        payload.ended.resourcesClosed
      )
    ) {
      return false;
    }
    ports.db.confirmInstanceEnd(id, payload.ended.reason);
    ports.confirmed(row, generation(row));
    issued.delete(id);
    delivering.delete(id);
    ports.changed(machineId, row.endIntent === "delete" ? id : undefined);
    if (row.endIntent === "delete-transcript") {
      finishTranscript(row);
    }
    return true;
  };

  /**
   * Whether the machine's last custody reading has a process for `id`:
   * held, attached, or a spawn or attach in flight. False when the machine
   * has no reading (it is away) or cannot read its custody.
   */
  const holds = (machineId: string, id: string): boolean => {
    const snapshot = snapshots.get(machineId);
    return (
      snapshot?.custody.state === "available" &&
      (snapshot.custody.instances.includes(id) ||
        snapshot.attached.includes(id) ||
        (snapshot.custody.pending ?? []).includes(id))
    );
  };

  /** Whether the machine itself said the session's process is gone, and none was started since: true whatever it can read of its custody. */
  const goneByWord = (id: string): boolean => {
    const row = ports.db.ownedInstance(id);
    return !!row && saidGone.get(id) === generation(row);
  };

  return {
    holds,
    goneByWord,
    /** The machine said the session's process `processGeneration` is gone ({@link goneByWord}). */
    heardGone: (id: string, processGeneration: string): void => {
      saidGone.set(id, processGeneration);
    },
    /**
     * Whether the session has no process: its machine said so of it, or its
     * last custody reading has none. A machine that cannot read its custody
     * has said nothing by that.
     */
    ruledOut: (machineId: string, id: string): boolean =>
      goneByWord(id) ||
      (snapshots.get(machineId)?.custody.state === "available" &&
        !holds(machineId, id)),
    /**
     * Whether the session's stop is stored and has not gone to its machine on
     * this connection: the machine cannot say yet which sessions it runs, and
     * this one's stop needs that ({@link stopsUnread}).
     */
    unsent: (id: string): boolean => {
      const row = ports.db.ownedInstance(id);
      return (
        !!row?.endIntent &&
        !row.endConfirmedAt &&
        issued.get(id)?.generation !== generation(row)
      );
    },
    /**
     * A session is about to start again, which takes its unconfirmed stop
     * back: one its machine has not been sent goes now, ahead of the start,
     * which names a process of its own.
     */
    sendStopAhead: (id: string): void => {
      const row = ports.db.ownedInstance(id);
      if (
        row?.endIntent !== "stop" ||
        row.endConfirmedAt ||
        delivering.get(id) === generation(row) ||
        !stopsUnread(row)
      ) {
        return;
      }
      const snapshot = snapshots.get(row.machineId);
      sendStop(
        row,
        ports.db.ownedToReconcile(row.machineId, snapshot?.attached ?? [])
      );
    },
    preserveUnattached: (id: string) => preservedUnattached.add(id),
    restoring: (id: string) => {
      const prior = attaching.get(id);
      if (!prior) {
        attaching.set(id, { at: Date.now() + 1000, attempts: 1 });
      }
      unavailable.delete(id);
    },
    unavailable: (id: string) => {
      unavailable.add(id);
      attaching.delete(id);
    },
    endSession,
    answered: (requestId: string, ok: boolean) => {
      const request = requests.get(requestId);
      requests.delete(requestId);
      if (request && !ok) {
        delivering.delete(request.id);
      }
    },
    oweEndSession,
    /** Every transcript's deletion owed on `machineId` tried again now, whatever wait its last try set: what it waited for has moved. */
    deleteAgain: (machineId: string): void => {
      ports.db.deleteAgain(machineId);
      reconcile(machineId);
    },
    reconcile,
    confirm,
    deliveryFailed: (id: string) => delivering.delete(id),
    disconnect: (machineId: string) => {
      snapshots.delete(machineId);
      for (const id of ports.db.sessionIdsOn(machineId)) {
        delivering.delete(id);
        issued.delete(id);
        attaching.delete(id);
        unavailable.delete(id);
        preservedUnattached.delete(id);
      }
    },
  };
};
