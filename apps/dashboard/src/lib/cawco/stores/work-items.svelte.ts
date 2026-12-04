/**
 * Every work item a parent's delegate tray has been told of: read when the
 * parent's view opens, then kept by `work_item` frames; and a failed one's
 * dismissal and retry.
 */

import { detach } from "@cawco/core/detach";
import type { WorkItemSummary } from "@cawco/core/protocol";
import { workWords } from "@cawco/core/words/work";
import { hub } from "#lib/platform/hub.js";
import { hubData, hubRefusal } from "#lib/platform/hub-read.js";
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
 * A conversation's delegate tray as its page's server load read it, with
 * the first screen ((app)/session/[[id]]/+page.server.ts): `parent`'s work
 * items.
 */
export interface ServedTray {
  items: WorkItemSummary[];
  parent: string;
}

/** The tray this page's server load read; read in a server render as `page` is. */
const servedTray = (): ServedTray | null => servedPage.data.tray ?? null;

/** Each served tray's items by id, made once a tray (on the server, once a request). */
const servedRecords = new WeakMap<
  ServedTray,
  Record<string, WorkItemSummary>
>();

/**
 * The work items as drawn: on the server, the ones its load read (the store
 * is the page's, shared by every request there); in the page, the store's,
 * which starts from that same read (`seedWorkItems`).
 */
export function workItemsNow(): Record<string, WorkItemSummary> {
  if (browser) {
    return workItemsState.workItems;
  }
  const tray = servedTray();
  if (!tray) {
    return {};
  }
  let held = servedRecords.get(tray);
  if (!held) {
    held = Object.fromEntries(tray.items.map((item) => [item.id, item]));
    servedRecords.set(tray, held);
  }
  return held;
}

/**
 * The page's store starts from the tray its server read, so the tray the
 * server drew is the one the page draws as it hydrates. Called as the
 * session surface is made, before anything draws a tray; answers the
 * served tray, none when the page carries none.
 */
export function seedWorkItems(): ServedTray | null {
  const tray = servedTray();
  if (!tray) {
    return null;
  }
  for (const item of tray.items) {
    workItemsState.workItems[item.id] ??= item;
  }
  return tray;
}

/** Views whose delegate tray has been read — frames keep it after that. */
const trayRead = new Set<string>();

/**
 * A reconnect: the work-item frames broadcast while the socket was away are
 * lost, so every tray read so far is read again.
 */
export function rereadTrays(): void {
  const read = [...trayRead];
  trayRead.clear();
  for (const instanceId of read) {
    detach(loadWorkItems(instanceId), "loadWorkItems");
  }
}

/** The work items a view's delegate tray opens with (`GET /api/work-items`). */
export async function loadWorkItems(instanceId: string): Promise<void> {
  if (trayRead.has(instanceId)) {
    return;
  }
  trayRead.add(instanceId);
  const mark = readLeaves();
  const items = await load(
    hubData(hub.api["work-items"].get({ query: { parent: instanceId } }))
  );
  if (!items) {
    trayRead.delete(instanceId);
    return;
  }
  for (const item of items) {
    keepWorkItem(item, mark);
  }
}

/** A work item as a read that left at `mark` answered it, unless a frame for it came since. */
function keepWorkItem(item: WorkItemSummary, mark: number): void {
  if (!heardSince(`work_item:${item.id}`, mark)) {
    workItemsState.workItems[item.id] = item;
  }
}

/**
 * Takes a failed chip off its tray on every screen, with why: the reader's
 * reason, or the later item that replaced it. The hub records both.
 */
export function dismissWorkItem(
  id: string,
  why: { reason: string } | { replacedBy: string }
): Promise<void> {
  return workItemAct(
    hubData(hub.api["work-items"]({ id }).dismiss.post(why), (refused) =>
      hubRefusal(refused, workWords.notDismissedThen)
    )
  );
}

/**
 * Retry: the reader's word to the failed delegate's own session, which
 * reopens the same item there; answered once the session has read it.
 */
export function retryWorkItem(id: string): Promise<void> {
  return workItemAct(
    hubData(hub.api["work-items"]({ id }).retry.post(), (refused) =>
      hubRefusal(refused, workWords.notRetriedThen)
    )
  );
}

async function workItemAct(answered: Promise<WorkItemSummary>): Promise<void> {
  const mark = readLeaves();
  keepWorkItem(await answered, mark);
}

export function takeWorkItem(frame: FrameOf<"work_item">): void {
  heardFrame(`work_item:${frame.item.id}`);
  if (!equal(workItemsState.workItems[frame.item.id], frame.item)) {
    workItemsState.workItems[frame.item.id] = frame.item;
  }
}

/** The work items the delegate trays were told of. */
export const workItemsStore = {
  /** The work item a delegate session runs, when its parent's tray was told of it. */
  workItemFor: (instanceId: string): WorkItemSummary | undefined =>
    Object.values(workItemsNow()).find(
      (item) => item.instanceId === instanceId
    ),
};
