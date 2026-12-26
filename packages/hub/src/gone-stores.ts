/**
 * The deletions of transcripts that don't go through, as the person is told
 * of them in Needs you, and the one that waits on a store of conversations
 * that isn't there (agent conversation-store.ts): said once for the store,
 * however many deletions wait on it, with the person's word that the folder
 * is gone for good.
 *
 * That word goes to the machine, which then waits on the store no more, and
 * every deletion the machine is owed is tried again at once: each that
 * waited on that store alone is done, one that waits on another place says
 * so. Nothing is deleted from the store itself. The conversations stay out
 * of every list as any deleted one does (schema `purgedSessions`), and are
 * deleted from the store by its machine, should it come back.
 */
import type { FleetWatchNotice } from "@cawco/core/fleet-watch";
import type { GoneStore } from "@cawco/core/gone-store";
import { harnessSpec } from "@cawco/core/harness-refusal";
import type { InstanceRow } from "@cawco/core/protocol";
import { CONTROL_GIVE_UP_STORE } from "@cawco/core/session/controls";
import { harnessRefusedWords } from "@cawco/core/words/harness";
import type { DbShape } from "./db";
import type { FleetWatch } from "./fleet-watch";
import type { MachineCall } from "./machine-answers";

/** A transcript's deletion waits on files its machine can't read now: on `store`, where that isn't there. */
export class DeletionWaits extends Error {
  readonly store: GoneStore | null;

  constructor(said: string, store: GoneStore | null) {
    super(said);
    this.name = "DeletionWaits";
    this.store = store;
  }
}

export interface GoneStoresDeps {
  /** Runs a machine-scoped daemon function; throws the machine's own words. */
  readonly call: MachineCall;
  readonly db: Pick<DbShape, "keptWatchNotices">;
  /** Every transcript's deletion owed on a machine, tried again now (session-lifecycle.ts). */
  readonly deleteAgain: (machineId: string) => void;
  readonly machineName: (machineId: string) => string;
  readonly watch: () => Pick<FleetWatch, "settle" | "tellYou"> | undefined;
}

export const createGoneStores = ({
  call,
  db,
  deleteAgain,
  machineName,
  watch,
}: GoneStoresDeps) => {
  /** Whether `notice` is of `store` on `machineId`. */
  const isOf = (
    notice: FleetWatchNotice,
    machineId: string,
    store: GoneStore
  ): boolean =>
    notice.machineId === machineId &&
    notice.store?.root === store.root &&
    notice.store.harness === store.harness;

  /**
   * The deletion of session `row`'s transcript failed with `error`, its try
   * `attempts` in a row: said in Needs you, once while it stands (a hub
   * restart drops notices of ended sessions, and the next failure says it
   * again), and once for a store, whichever session's deletion met it first.
   */
  const failing = (row: InstanceRow, error: Error, attempts: number): void => {
    const machine = machineName(row.machineId);
    const store = error instanceof DeletionWaits ? error.store : null;
    let title: string = harnessRefusedWords.notDeletedTitle;
    let body = harnessRefusedWords.notDeleted(
      harnessSpec(row.harness).name,
      machine,
      attempts,
      error.message
    );
    if (store) {
      title = harnessRefusedWords.storeGoneTitle;
      body = harnessRefusedWords.storeGone(machine, error.message);
    } else if (error instanceof DeletionWaits) {
      title = harnessRefusedWords.deleteWaitsTitle;
      body = harnessRefusedWords.deleteWaits(machine, error.message);
    }
    const told = db
      .keptWatchNotices()
      .some((notice) =>
        store
          ? isOf(notice, row.machineId, store)
          : notice.instanceId === row.id && notice.title === title
      );
    if (!told) {
      watch()?.tellYou(
        row,
        title,
        body,
        store ? { cause: "store", store } : undefined
      );
    }
  };

  /** The store that notice `noticeId` tells of is gone for good, as the person says; false where no such notice stands. Throws while its machine can't be told. */
  const giveUp = async (noticeId: string): Promise<boolean> => {
    const notice = db.keptWatchNotices().find((one) => one.id === noticeId);
    if (!notice?.store) {
      return false;
    }
    const { machineId, store } = notice;
    await call(machineId, CONTROL_GIVE_UP_STORE, [store.harness, store.root]);
    console.log(
      `[gone-stores] ${machineName(machineId)}: ${store.root} is gone for good, as the person says; every deletion that waited for it is tried again`
    );
    watch()?.settle(noticeId);
    deleteAgain(machineId);
    return true;
  };

  return { failing, giveUp };
};

export type GoneStores = ReturnType<typeof createGoneStores>;
