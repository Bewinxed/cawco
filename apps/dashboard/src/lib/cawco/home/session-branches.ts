/**
 * A session and the sessions under it, as every flat tree in the rail
 * hangs them under its row (Recent's sessions, a project's running ones):
 * its delegates and the sessions it took charge of, newest first, at every depth, each level's split into the
 * ones listed and the ones behind its "N older" row (older.ts).
 */
import { topsIn } from "@cawco/core/project-membership";
import type { BoardRow } from "../links";
import { listedOf, type Pressing, waitsOnReader } from "../older";
import { sessionStatus } from "../session-status";
import { isFailed } from "../stores/board.svelte";
import type { MarkStatus } from "../TreeMark.svelte";
import { tree } from "../tree";
import { isTaken, lastAt } from "./home-state.svelte";

/** A session and the sessions under it (tree.ts), split by older.ts's rule. */
export interface Branch {
  children: Branch[];
  /** Every row under it, at any depth. */
  count: number;
  older: Branch[];
  recent: Branch[];
  row: BoardRow;
  under: BoardRow[];
}

/** `row`'s own branch over `under`, every row beneath it at any depth. */
export function branchOf(
  row: BoardRow,
  under: BoardRow[],
  pressing: Pressing
): Branch {
  const lines = tree([row, ...under], {
    order: (siblings) => [...siblings].sort((a, b) => lastAt(b) - lastAt(a)),
  });
  const byId = new Map<string, Branch>();
  const roots: Branch[] = [];
  for (const line of lines) {
    const node: Branch = {
      row: line.row,
      children: [],
      count: line.descendants.length,
      older: [],
      recent: [],
      under: line.descendants,
    };
    byId.set(line.row.id, node);
    const parent = line.parent ? byId.get(line.parent) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  for (const node of byId.values()) {
    if (node.children.length === 0) {
      continue;
    }
    const { listed, older } = listedOf(node.children, pressingIn(pressing));
    node.recent = listed;
    node.older = older;
  }
  return byId.get(row.id) ?? roots[0];
}

/** Whether a session, or any it started, is pressing (older.ts). */
export const pressingIn =
  (pressing: Pressing) =>
  (node: Pick<Branch, "row" | "under">): boolean =>
    pressing(node.row) || node.under.some(pressing);

/** Whether the conversation in front is one of `trees`, or under one. */
export const inFront = (trees: Branch[], active: string | null): boolean =>
  active !== null &&
  trees.some(
    (node) =>
      node.row.id === active || node.under.some((row) => row.id === active)
  );

/** How many rows `trees` hold, themselves included. */
export const rowsIn = (trees: Branch[]): number =>
  trees.reduce((held, node) => held + 1 + node.count, 0);

/**
 * The sessions of `under` another took charge of that wait on the reader. A
 * delegate's ask marks the session at its top (core `shownNeedingYou`);
 * theirs stand in their own conversations, so the row they fold under is
 * marked from here.
 */
export const takenWaiting = (under: readonly BoardRow[]): BoardRow[] =>
  under.filter((row) => isTaken(row) && waitsOnReader(row));

/** What waits in {@link takenWaiting} as a mark says it: an ask before a stop at a limit; undefined for nothing. */
export const waitingMark = (
  under: readonly BoardRow[]
): MarkStatus | undefined => {
  const waiting = takenWaiting(under);
  if (waiting.length === 0) {
    return;
  }
  return waiting.every((row) => row.stalled || isFailed(row)) ? "fail" : "attn";
};

/** A row's own mark in a tree, unless what waits under it has more to say: undefined leaves the row its own. */
export const markOver = (
  row: BoardRow,
  under: readonly BoardRow[]
): MarkStatus | undefined => {
  const waiting = waitingMark(under);
  const own = waiting && sessionStatus(row);
  return own === "fail" || own === "attn" || own === "away"
    ? undefined
    : waiting;
};

/** Each top's rows under it among `rows`, at any depth, the tops read off `byId`. */
export function delegatesByTop(
  rows: BoardRow[],
  byId: ReadonlyMap<string, BoardRow>
): Map<string, BoardRow[]> {
  const topOf = topsIn(byId);
  const under = new Map<string, BoardRow[]>();
  for (const row of rows) {
    const top = topOf(row);
    if (top !== row) {
      const held = under.get(top.id);
      if (held) {
        held.push(row);
      } else {
        under.set(top.id, [row]);
      }
    }
  }
  return under;
}
