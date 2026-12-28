/**
 * What a delegate's chip in its parent's tray says while it waits to start
 * or to land (the dashboard's DelegateTray): `short`, the few words the chip
 * holds whole beside its title; `words`, the whole of it, for the chip's
 * panel and its row under "+N" (core protocol.ts `WorkItemSummary`).
 */
import type { CommandQueue, QueueSlot } from "../commands/controls";
import { queueWords } from "./queue";

/** A wait as its chip says it (`short`) and as its panel says it whole (`words`). */
export interface WaitWords {
  short: string;
  words: string;
}

/** A shared slot's wait, as its chip says it. */
const SLOT_SHORT: Record<QueueSlot, string> = {
  boundary: "starting up",
  build: "waiting to build",
  folder: "waiting its turn",
  heavy: "waiting for a slot",
  sim: "waiting for a simulator",
  template: "waiting for a simulator",
};

export const delegateWaitWords = {
  /** Queued: the live work it waits for changes the same files (`globs`). */
  behind: (title: string, globs: string): WaitWords => ({
    short: `behind ${title}`,
    words: `waiting for “${title}” on ${globs}`,
  }),
  /** Queued with no live work in its way: it starts in a moment. */
  queued: (owns: readonly string[]): WaitWords => ({
    short: "queued",
    words:
      owns.length > 0
        ? `queued to start: ${owns.join(", ")}`
        : "queued to start",
  }),
  /** Queued, or landing, while its machine is paused (`paused`: "studio-mac is paused until 00:57"). */
  paused: (clock: string, paused: string): WaitWords => ({
    short: `paused until ${clock}`,
    words: paused,
  }),
  /** Queued: no folder of its project can take it, and the person is asked for one. */
  place: {
    short: "needs a folder",
    words: "waiting for a folder to work in",
  } satisfies WaitWords,
  /** Queued: its workspace can't be made yet, for `why`, and is tried again. */
  uncut: (why: string): WaitWords => ({
    short: "waiting for its workspace",
    words: `its workspace can't be made yet: ${why}`,
  }),
  /** Queued, and its kept request does not read: it never starts. */
  unread: {
    short: "can't start",
    words: "request can't be read",
  } satisfies WaitWords,
  /** Landing, waiting for a shared slot on its machine. */
  slot: (queue: CommandQueue): WaitWords => ({
    short: SLOT_SHORT[queue.slot],
    words: queueWords(queue),
  }),
  /** Done, waiting for the `count` items it delegated (`named`: each title and id) to end before it lands. */
  delegates: (count: number, named: string): WaitWords => ({
    short:
      count === 1 ? "waiting for 1 delegate" : `waiting for ${count} delegates`,
    words: `waiting for ${count === 1 ? "1 delegate" : `${count} delegates`}: ${named}`,
  }),
  /** Held for something other than its landing (a check of its work): already a few words. */
  held: (words: string): WaitWords => ({ short: words, words }),
  /** Landing, waiting its turn behind `who` and `more` others on `branch`. */
  landing: (branch: string, who: string, more: number): WaitWords => ({
    short: "waiting to land",
    words: `queued to land on ${branch} behind ${who}${more > 0 ? ` and ${more} more` : ""}`,
  }),
} as const;
