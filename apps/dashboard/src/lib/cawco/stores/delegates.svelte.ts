/**
 * A session's children: what its tray lists (its delegates' work items, the
 * sessions it started, and the pull and merge requests it opened and owns),
 * and what each delegate asked its parent and was answered, read as its card
 * comes on screen and kept by the hub's pushes.
 */

import { detach } from "@cawco/core/detach";
import {
  DELEGATE_SUMMARIES_LIMIT,
  type DelegateEvent,
  type DelegateSummary,
} from "@cawco/core/protocol";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import {
  type DelegateRecord,
  delegateRecord,
  settledAsk,
} from "../delegate-record";

const delegatesState = $state<{
  /**
   * What the hub summed up of each delegate whose card came on screen, keyed
   * by the delegate ({@link readDelegate}). Kept apart from the session it
   * belongs to because the reader of this traffic is the *parent*: a
   * delegate card renders its child's exchange, not its own.
   */
  delegateRead: Record<string, DelegateSummary>;

  /**
   * The delegate events pushed while this page stood, keyed by the delegate
   * they are about, in id order; those a later read already counts are
   * dropped as it lands.
   */
  delegateHeard: Record<string, DelegateEvent[]>;
}>({
  delegateRead: {},
  delegateHeard: {},
});

/**
 * The delegates whose summaries this connection read or is reading, by the
 * parent whose transcript draws their cards: each is read once per
 * connection, and pushes keep it after that.
 */
const delegatesRead = new Map<string, Set<string>>();

/** The delegates asked for since the last batch left, by parent. */
const delegatesAsked = new Map<string, Set<string>>();

/**
 * A delegate card came on screen: its summary is read with every other card
 * that came on screen in the same task, a batch per parent of at most
 * {@link DELEGATE_SUMMARIES_LIMIT}. The cold load reads what the screen
 * draws, never every delegate the parent ever ran.
 */
export function readDelegate(parent: string, instanceId: string): void {
  const read = delegatesRead.get(parent) ?? new Set<string>();
  if (read.has(instanceId)) {
    return;
  }
  delegatesRead.set(parent, read.add(instanceId));
  const asked = delegatesAsked.get(parent) ?? new Set<string>();
  if (delegatesAsked.size === 0) {
    queueMicrotask(sendDelegateReads);
  }
  delegatesAsked.set(parent, asked.add(instanceId));
}

/**
 * A reconnect: the delegate events broadcast while the socket was away are
 * lost, so every summary read so far is read again.
 */
export function rereadDelegates(): void {
  const read = [...delegatesRead];
  delegatesRead.clear();
  for (const [parent, delegates] of read) {
    for (const instanceId of delegates) {
      readDelegate(parent, instanceId);
    }
  }
}

function sendDelegateReads(): void {
  const asked = [...delegatesAsked];
  delegatesAsked.clear();
  for (const [parent, delegates] of asked) {
    const all = [...delegates];
    for (let at = 0; at < all.length; at += DELEGATE_SUMMARIES_LIMIT) {
      detach(
        loadDelegates(parent, all.slice(at, at + DELEGATE_SUMMARIES_LIMIT)),
        "loadDelegates"
      );
    }
  }
}

/**
 * The person's answer to a delegate's reach ask, from its card: they stand
 * above every session, so they grant or refuse it as its parent would
 * (hub reach-calls.ts `answer`). Its settling reaches the card as the
 * parent's answer would, a delegate event. Throws the hub's refusal.
 */
export async function answerReachAsk(
  requestId: string,
  allow: boolean
): Promise<void> {
  await hubData(hub.api["delegate-asks"]({ requestId }).answer.post({ allow }));
}

/**
 * What these delegates asked their parent, what it answered and what they
 * reported, before their cards came on screen (`POST /api/delegate-summaries`).
 * Broadcast as it happens *and* readable here, for the same reason the
 * hand-offs are: an exchange that settled an hour ago is still the record,
 * and a settled ask is never pushed again. A read that fails leaves the
 * cards on the transcript markers, and the next time they come on screen
 * tries again.
 */
async function loadDelegates(
  parent: string,
  delegates: string[]
): Promise<void> {
  let summaries: DelegateSummary[];
  try {
    summaries = await hubData(
      hub.api["delegate-summaries"].post({ parent, instances: delegates }),
      ({ response }) => new Error(`${response.status} ${response.statusText}`)
    );
  } catch (error) {
    console.error("[cawco] /api/delegate-summaries failed:", error);
    const read = delegatesRead.get(parent);
    for (const instanceId of delegates) {
      read?.delete(instanceId);
    }
    return;
  }
  for (const summary of summaries) {
    // A reconnect's read can land before the one it replaced: the newer stays.
    if (
      (delegatesState.delegateRead[summary.instanceId]?.through ?? 0) >
      summary.through
    ) {
      continue;
    }
    delegatesState.delegateRead[summary.instanceId] = summary;
    const heard = delegatesState.delegateHeard[summary.instanceId];
    if (heard) {
      delegatesState.delegateHeard[summary.instanceId] = heard.filter(
        (event) => event.id > summary.through
      );
    }
  }
}

/**
 * Files one of the hub's pushed delegate events under the delegate it is
 * about, in id order. The read and the pushes overlap by however long the
 * read was out: a row already held, or one the delegate's read summary
 * already counts, is dropped ({@link delegateRecord} folds the rest).
 */
export function hearDelegateEvent(event: DelegateEvent): void {
  // An ask withdrawn is the same row again: it waits on no one from here.
  if (event.kind === "ask" && event.status === "withdrawn") {
    const read = delegatesState.delegateRead[event.instanceId];
    const over = settledAsk(event, event.status);
    if (over && read?.pending.some((ask) => ask.id === event.id)) {
      read.pending = read.pending.filter((ask) => ask.id !== event.id);
      read.settled.push(over);
    }
    const heard = delegatesState.delegateHeard[event.instanceId];
    if (heard) {
      delegatesState.delegateHeard[event.instanceId] = heard.map((row) =>
        row.id === event.id ? event : row
      );
    }
    return;
  }
  if (
    event.id <= (delegatesState.delegateRead[event.instanceId]?.through ?? 0)
  ) {
    return;
  }
  // Written, then read back: a `$state` write lands on the proxy and never on
  // the literal, so filing into the literal would put the row where the UI
  // cannot see it.
  delegatesState.delegateHeard[event.instanceId] ??= [];
  const list = delegatesState.delegateHeard[event.instanceId];
  if (list.some((row) => row.id === event.id)) {
    return;
  }
  const after = list.findIndex((row) => row.id > event.id);
  if (after === -1) {
    list.push(event);
  } else {
    list.splice(after, 0, event);
  }
}

/** A session's tray of what it started, and each delegate's exchange with its parent. */
export const delegatesStore = {
  /**
   * What one delegate's card draws of its exchange with its parent, once
   * {@link readDelegate} asked for it. Empty for a delegate whose traffic
   * predates the table: its card falls back to reading the markers out of
   * the parent's transcript.
   */
  delegateOf: (instanceId: string): DelegateRecord =>
    delegateRecord(
      delegatesState.delegateRead[instanceId],
      delegatesState.delegateHeard[instanceId] ?? []
    ),
};
