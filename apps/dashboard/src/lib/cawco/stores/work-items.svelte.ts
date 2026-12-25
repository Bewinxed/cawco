/**
 * Every work item a parent's delegate tray has been told of: read when the
 * parent's view opens, then kept by `work_item` frames; and a failed one's
 * dismissal and retry.
 */

import { detach } from "@cawco/core/detach";
import type { WorkItemSummary } from "@cawco/core/protocol";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { browser } from "$app/env";
import { page as servedPage } from "$app/state";
import { heardFrame, heardSince, readLeaves } from "../heard";
import type { FrameOf } from "../hub/frames";
import { load } from "../hub/load";
import { equal } from "./same";

export const workItemsState = $state<{
  /**
   * Every work item a parent's delegate tray has been told of, by item id:
   * read when the parent's view opens, then kept by `work_item` frames.
   */
  workItems: Record<string, WorkItemSummary>;
}>({
  workItems: {},
});

/**
 * A conversation's delegates as its page's server load read them, with
 * the first screen ((app)/session/[[id]]/+page.server.ts): `parent`'s work
 * items, drawn where its delegates stand (the sidebar folds them under it).
 */
export interface ServedTray {
  items: WorkItemSummary[];
  parent: string;
}

/** The trays this page's server load read, one a pane it drew; read in a server render as `page` is. */
const servedTrays = (): ServedTray[] => servedPage.data.trays ?? [];

/** The served trays' items by id, made once a load (on the server, once a request). */
const servedRecords = new WeakMap<
  ServedTray[],
  Record<string, WorkItemSummary>
>();

/**
 * The work items as drawn: on the server, the ones its load read (the store
 * is the page's, shared by every request there); in the page, the store's,
 * which starts from that same read (`seedWorkItems`).
 */
function workItemsNow(): Record<string, WorkItemSummary> {
  if (browser) {
    return workItemsState.workItems;
  }
  const trays = servedTrays();
  let held = servedRecords.get(trays);
  if (!held) {
    held = Object.fromEntries(
      trays.flatMap((tray) => tray.items.map((item) => [item.id, item]))
    );
    servedRecords.set(trays, held);
  }
  return held;
}

/**
 * The page's store starts from the delegates its server read, so what the
 * server drew of them is what the page draws as it hydrates. Called as the
 * session surface is made, before anything draws them.
 */
export function seedWorkItems(): void {
  const trays = servedTrays();
  for (const tray of trays) {
    for (const item of tray.items) {
      workItemsState.workItems[item.id] ??= item;
    }
  }
}

/**
 * How much of a conversation's delegates a view reads: the running and just
 * ended ones (`tray`), or with them every ended one that stands on a step of
 * its present plan (`plan`), as its overview draws them.
 */
type DelegatesRead = "plan" | "tray";

/**
 * The conversations whose delegates a view asked for, how much of them, and
 * whether the last read of them landed; frames keep them after that, and a
 * `plan` read is made again as the plan changes ({@link rereadOnPlan}).
 */
const delegatesRead = new Map<
  string,
  { landed: boolean; read: DelegatesRead }
>();

/** The conversations whose delegates a read is out for now. */
const readsOut = new Set<string>();

/** Of those, the ones to read again once it lands: something moved since it left. */
const readsOwed = new Set<string>();

/**
 * A reconnect: the work-item frames broadcast while the socket was away are
 * lost, so every conversation's delegates read so far are read again.
 */
export function rereadTrays(): void {
  for (const instanceId of delegatesRead.keys()) {
    detach(readDelegates(instanceId), "readDelegates");
  }
}

/**
 * A plan frame came for `instanceId`: its delegates are read again when the
 * ended ones are read by its plan. A write of a plan moves an ended delegate
 * to another step, or off the plan, with no `work_item` frame (hub
 * work-items.ts `placeOnSteps`), and has by the time its own frame goes out.
 */
export function rereadOnPlan(instanceId: string): void {
  if (delegatesRead.get(instanceId)?.read === "plan") {
    detach(readDelegates(instanceId), "readDelegates");
  }
}

/**
 * A conversation's delegates as a view of it opens (`GET /api/work-items`):
 * read once, and again when a view asks for more of them than was read, or
 * the last read failed. The socket must follow its plan for a `plan` read to
 * stay current.
 */
export async function loadWorkItems(
  instanceId: string,
  read: DelegatesRead = "tray"
): Promise<void> {
  const had = delegatesRead.get(instanceId);
  const covers = had?.read === read || had?.read === "plan";
  if (had && covers && (had.landed || readsOut.has(instanceId))) {
    return;
  }
  delegatesRead.set(instanceId, {
    landed: false,
    read: had && covers ? had.read : read,
  });
  await readDelegates(instanceId);
}

/** Reads a conversation's delegates, one read at a time: one asked while another is out is made once that lands. */
async function readDelegates(instanceId: string): Promise<void> {
  if (readsOut.has(instanceId)) {
    readsOwed.add(instanceId);
    return;
  }
  readsOut.add(instanceId);
  try {
    await readDelegatesNow(instanceId);
  } finally {
    readsOut.delete(instanceId);
  }
  if (readsOwed.delete(instanceId)) {
    await readDelegates(instanceId);
  }
}

async function readDelegatesNow(instanceId: string): Promise<void> {
  const read = delegatesRead.get(instanceId)?.read ?? "tray";
  const mark = readLeaves();
  const items = await load(
    hubData(
      hub.api["work-items"].get({
        query: {
          parent: instanceId,
          ...(read === "plan" ? { ended: read } : {}),
        },
      })
    )
  );
  // Asked for more of them meanwhile, this read is not the one asked for.
  const asked = delegatesRead.get(instanceId);
  if (asked?.read === read) {
    asked.landed = items !== null;
  }
  if (!items) {
    return;
  }
  for (const item of items) {
    keepWorkItem(item, mark);
  }
  if (read === "plan") {
    takeOffSteps(instanceId, new Set(items.map((item) => item.id)), mark);
  }
}

/** Every delegate of `instanceId` held here that a `plan` read which left at `mark` did not answer stands on no step of its plan. */
function takeOffSteps(
  instanceId: string,
  answered: ReadonlySet<string>,
  mark: number
): void {
  for (const item of Object.values(workItemsState.workItems)) {
    if (
      item.parentInstanceId === instanceId &&
      item.step &&
      !answered.has(item.id)
    ) {
      keepWorkItem({ ...item, step: null }, mark);
    }
  }
}

/** A work item as a read that left at `mark` answered it, unless a frame for it came since. */
function keepWorkItem(item: WorkItemSummary, mark: number): void {
  if (!heardSince(`work_item:${item.id}`, mark)) {
    workItemsState.workItems[item.id] = item;
  }
}

export function takeWorkItem(frame: FrameOf<"work_item">): void {
  heardFrame(`work_item:${frame.item.id}`);
  if (!equal(workItemsState.workItems[frame.item.id], frame.item)) {
    workItemsState.workItems[frame.item.id] = frame.item;
  }
}

/** Each session's work items, the first filed first. */
const byParent = $derived(
  Map.groupBy(
    Object.values(workItemsNow()).toSorted((a, b) => a.createdAt - b.createdAt),
    (item) => item.parentInstanceId
  )
);

/** The work items the delegate trays were told of. */
export const workItemsStore = {
  /** A session's work items as its overview draws them: the live ones, and the ended ones that stand on a step of its plan. */
  onPlanOf: (instanceId: string): WorkItemSummary[] =>
    (byParent.get(instanceId) ?? []).filter(
      (item) => item.endedAt === null || !!item.step
    ),
  /** The work item a delegate session runs, when its parent's tray was told of it. */
  workItemFor: (instanceId: string): WorkItemSummary | undefined =>
    Object.values(workItemsNow()).find(
      (item) => item.instanceId === instanceId
    ),
};
