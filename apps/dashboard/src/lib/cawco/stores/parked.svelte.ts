/**
 * What sessions put to the person outside a tool call (core parked.ts), as
 * the hub last listed them: every pick, quick and enlarged. One list a
 * session, whichever surface shows it (its pane's composer and transcript,
 * the overview), so an item answered on one leaves them all at once.
 *
 * A session's list is kept while something on this page holds it
 * ({@link holdParked}) and read when its holder asks ({@link readParked}), as
 * what needs the person may have moved (stores/needs `questionsMoved`).
 */
import { detach } from "@cawco/core/detach";
import {
  type ParkedItem,
  parkedId,
  parkedOpen,
  parkedOver,
} from "@cawco/core/parked";
import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import { hubData } from "#lib/platform/hub-read.js";
import { endAnsweredPicks } from "../ask-drafts.svelte";

/** Each held session's list, oldest first; none before its first read lands. */
const lists = new SvelteMap<string, ParkedItem[]>();
/** The held sessions a read was answered or failed for. */
const tried = new SvelteSet<string>();
/** The sessions a read is out for now. */
const reading = new SvelteSet<string>();
/** Of those, the ones to read again once it lands: something moved since it left. */
const owed = new Set<string>();
/** The held sessions, counted by holder. */
const holders = new Map<string, number>();
/**
 * Items answered on this page, by id: gone at once, and gone from every list
 * that holds them, whichever is read again first (one handed up is in its
 * maker's list and its holder's). Each with its place in {@link order} once a
 * list said it closed; only a read that left after that and says it open is
 * the item asked again, which waits as any other.
 */
const answered = new SvelteMap<string, number | null>();
/** The order reads leave and closings are heard in. */
let order = 0;

/** What a read that left at `left` says of the items answered here. */
function hearAnswered(items: readonly ParkedItem[], left: number): void {
  for (const item of items) {
    const id = parkedId(item);
    const closed = answered.get(id);
    if (closed === undefined) {
      continue;
    }
    if (!parkedOpen(item)) {
      if (closed === null) {
        order += 1;
        answered.set(id, order);
      }
    } else if (closed !== null && left > closed) {
      answered.delete(id);
    }
  }
}

let sweepAsked = false;

/** Drops the lists nothing holds, once this task's holds and releases are all in: a session let go and held again in it keeps its list. */
function sweep(): void {
  sweepAsked = false;
  for (const id of [...lists.keys(), ...tried]) {
    if (!holders.has(id)) {
      lists.delete(id);
      tried.delete(id);
    }
  }
}

/** Keeps these sessions' lists until the release it returns: an effect is `$effect(() => holdParked(ids))`. */
export function holdParked(instanceIds: readonly string[]): () => void {
  const ids = new Set(instanceIds);
  for (const id of ids) {
    holders.set(id, (holders.get(id) ?? 0) + 1);
  }
  return () => {
    for (const id of ids) {
      const left = (holders.get(id) ?? 0) - 1;
      if (left > 0) {
        holders.set(id, left);
      } else {
        holders.delete(id);
      }
    }
    ids.clear();
    if (!sweepAsked) {
      sweepAsked = true;
      queueMicrotask(sweep);
    }
  };
}

/**
 * A held session's list read again, one read at a time: one asked while
 * another is out goes once that lands. One that fails leaves the last
 * standing, said in the log, and the next move reads again.
 */
export const readParked = (instanceId: string): void =>
  untrack(() => {
    if (reading.has(instanceId)) {
      owed.add(instanceId);
      return;
    }
    reading.add(instanceId);
    order += 1;
    const left = order;
    detach(
      hubData(
        hub.api
          .instances({ id: instanceId })
          .parked.get({ query: { every: "1" } })
      )
        .then(({ items }) => {
          hearAnswered(items, left);
          if (holders.has(instanceId)) {
            lists.set(instanceId, items);
          }
          detach(endAnsweredPicks(items), "end answered picks' drafts");
        })
        .finally(() => {
          reading.delete(instanceId);
          if (holders.has(instanceId)) {
            tried.add(instanceId);
          }
          if (owed.delete(instanceId) && holders.has(instanceId)) {
            readParked(instanceId);
          }
        }),
      "read parked picks"
    );
  });

/** Each held session's picks and decision cards. */
export const parkedStore = {
  /** Item `item` was answered on this page: it waits on the person no more. */
  answered: (item: ParkedItem): void => {
    answered.set(parkedId(item), null);
  },
  /** Whether `item` still asks something of the person, now or once what it is about has been changed (stores/changing.svelte.ts says which). */
  asks: (item: ParkedItem): boolean =>
    !(parkedOver(item) || answered.has(parkedId(item))),
  /** A held session's list as the hub last gave it; undefined before its first. */
  itemsOf: (instanceId: string): ParkedItem[] | undefined =>
    lists.get(instanceId),
  /** A held session's list has been asked for, and no read of it is out. */
  settled: (instanceId: string): boolean =>
    tried.has(instanceId) && !reading.has(instanceId),
  /** A held session's list has been answered, or failed, since it was held. */
  tried: (instanceId: string): boolean => tried.has(instanceId),
};
