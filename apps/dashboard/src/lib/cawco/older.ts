/**
 * Recent and older: the one rule for how many rows a parent lists under it,
 * whatever the parent is (a group of Recent and its sessions, a project and
 * its unattended ones, a session and its delegates, a delegate and its own).
 * It lists what is pressing — running or waiting on the reader, or any row
 * with one such under it — topped up from the newest of the rest until it
 * lists OLDER_ROWS rows, and folds what remains under one "N older" row (OlderRows), unless only one remains: a
 * fold that would hide one row lists it instead, at the same height.
 *
 * Nothing is listed for having moved lately: one session starts a hundred
 * delegates in a day, and a day's worth listed whole is the four thousand
 * pixels of rail the fold is for. So the rule reads no clock, and the time
 * passing draws no list again.
 */

import type { BoardRow } from "./links";
import { sessionStatus } from "./session-status";
import { asksStore } from "./stores/asks.svelte";
import { boardStore } from "./stores/board.svelte";

/** Rows a parent lists unfolded, and its older box shows before it scrolls. */
export const OLDER_ROWS = 6;

/** Every row running now: the sessions. */
const runningIds = (): Set<string> =>
  new Set(boardStore.runningInstances.map((row) => row.id));

/** Whether a session waits on the reader: an ask, or its stop at its account's limit. */
export const waitsOnReader = (row: BoardRow): boolean =>
  asksStore.activityOf(row.id) === "blocked" || !!row.stalled;

/** Whether a session is pressing: running now, or waiting on the reader. */
export type Pressing = (row: BoardRow) => boolean;

/** The rule's reading of the fleet, read once by the list that asks. */
export const pressingNow = (): Pressing => {
  const running = runningIds();
  return (row) => running.has(row.id) || waitsOnReader(row);
};

/**
 * A parent's rows as it lists them, and the ones that fold under its "N
 * older" row, each in the order they came. `rows` are the rows directly
 * under it (sessions, transcripts stored on a machine, delegates), newest
 * first by the list's own order; `pressing` answers for a row and every row
 * in its tree, so a tree stays whole on the side its top row is on and
 * nothing pressing is ever folded away.
 */
export function listedOf<T>(
  rows: readonly T[],
  pressing: (row: T) => boolean
): { listed: T[]; older: T[] } {
  const held = rows.map((row) => ({ row, listed: pressing(row) }));
  const rest = held.filter((one) => !one.listed);
  const room = Math.max(0, OLDER_ROWS - (held.length - rest.length));
  for (const one of rest.length - room > 1 ? rest.slice(0, room) : rest) {
    one.listed = true;
  }
  return {
    listed: held.filter((one) => one.listed).map((one) => one.row),
    older: held.filter((one) => !one.listed).map((one) => one.row),
  };
}

/**
 * How many of these rows failed: the status SessionMark draws the red dot
 * for, so the count and the dot are one rule.
 */
export const failedIn = (rows: Iterable<BoardRow>): number => {
  let failed = 0;
  for (const row of rows) {
    if (sessionStatus(row) === "fail") {
      failed += 1;
    }
  }
  return failed;
};

/**
 * What a folded line keeps out of sight, as its words say it after its own
 * count, apart from it: "3 failed", "2 running". One form for every line
 * that folds rows away (an "N older" row, a machine's "Show N more", a
 * closed Recent).
 */
const foldedWords = (count: number, word: string): string => `${count} ${word}`;

/** The failures a folded line keeps out of sight, as its words say them. */
export const failedWords = (failed: number): string =>
  foldedWords(failed, "failed");
