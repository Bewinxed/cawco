/**
 * The workspace's tree as it is kept and served: its shapes, and the one
 * reader of a kept copy, whole or none, never a part. The client store
 * (workspace.svelte.ts) reads localStorage's copy with it, and the layout's
 * server load (`(app)/+layout.server.ts`) the cookies', so the first paint
 * and hydration draw one tree. Nothing here is reactive: the server imports
 * it without the client store and its module-level `$state`.
 */
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { z } from "zod";
import { SessionContextSchema } from "#lib/cawco/stored-shapes.js";

/** A split: two or more children laid out along one axis. */
export interface BranchNode {
  dir: "h" | "v";
  id: string;
  kids: PaneNode[];
  /** Percentages, one per child, summing to 100. Written by paneforge. */
  sizes: number[];
  t: "b";
}

/** A group of tabs with one showing — VS Code's editor group. */
export interface LeafNode {
  /** `null` is the fleet board: a leaf holding nothing is where you start. */
  active: string | null;
  id: string;
  /**
   * The tab in front and the tab it was opened from, while that holds: kept
   * from the open until another tab is shown, so closing it goes back to
   * where it came from (a browser's opener). Absent once forgotten.
   */
  opened?: { from: string; id: string } | null;
  t: "l";
  tabs: string[];
}

export type PaneNode = BranchNode | LeafNode;

/** How a stored conversation is addressed: which machine, which folder, which harness. */
export interface SessionContext {
  cwd: string;
  harness: HarnessKind;
  machine: string;
}

export interface WorkspaceV1 {
  /**
   * The address of every conversation the tree holds.
   *
   * This lives HERE, beside the ids that need it, rather than being looked
   * up in the working set — which is a most-recently-used record with a cap
   * on it, and evicts. The tree can hold more tabs than that cap remembers,
   * so an evicted conversation came back addressed by id alone, resolved to
   * a different session that happened to share it, and rendered as
   * unreachable. Two records of one fact, one of them allowed to forget.
   */
  ctx?: Record<string, SessionContext>;
  focusedLeaf: string;
  root: PaneNode;
  v: 1;
}

/** Whether a parsed value is actually a tree, and not merely JSON. */
export function isTree(node: unknown): node is PaneNode {
  if (!node || typeof node !== "object") {
    return false;
  }
  const t: unknown = Reflect.get(node, "t");
  const id: unknown = Reflect.get(node, "id");
  if (t === "l") {
    return typeof id === "string" && Array.isArray(Reflect.get(node, "tabs"));
  }
  if (t === "b") {
    const dir: unknown = Reflect.get(node, "dir");
    const kids: unknown = Reflect.get(node, "kids");
    return (
      typeof id === "string" &&
      (dir === "h" || dir === "v") &&
      Array.isArray(kids) &&
      kids.length > 0 &&
      kids.every(isTree)
    );
  }
  return false;
}

/** Each session's kept context that is still its shape. */
const CONTEXTS = z
  .record(z.string(), SessionContextSchema.optional().catch(undefined))
  .transform((all) =>
    Object.fromEntries(
      Object.entries(all).filter(
        (entry): entry is [string, SessionContext] => entry[1] !== undefined
      )
    )
  );

/** A kept tree, whole or null, its focus on a group it holds; its addresses (`ctx`) those still their shape. */
export function parseWorkspace(
  raw: string | null | undefined
): WorkspaceV1 | null {
  if (!raw) {
    return null;
  }
  try {
    const held: unknown = JSON.parse(raw);
    if (typeof held !== "object" || held === null) {
      return null;
    }
    const root: unknown = Reflect.get(held, "root");
    const focusedLeaf: unknown = Reflect.get(held, "focusedLeaf");
    const ctx: unknown = Reflect.get(held, "ctx");
    if (
      Reflect.get(held, "v") !== 1 ||
      !isTree(root) ||
      typeof focusedLeaf !== "string"
    ) {
      return null;
    }
    return {
      v: 1,
      root,
      focusedLeaf: focusedIn({ v: 1, root, focusedLeaf }).id,
      ...(typeof ctx === "object" && ctx !== null
        ? { ctx: CONTEXTS.parse(ctx) }
        : {}),
    };
  } catch {
    return null;
  }
}

/** The addresses kept apart from the tree (the server's second cookie); none when unreadable. */
export function parseContexts(
  raw: string | null | undefined
): Record<string, SessionContext> {
  try {
    return CONTEXTS.catch({}).parse(JSON.parse(raw ?? "{}"));
  } catch {
    return {};
  }
}

/** Every group of the tree, in order. */
export function leavesOf(node: PaneNode, out: LeafNode[] = []): LeafNode[] {
  if (node.t === "l") {
    out.push(node);
  } else {
    for (const kid of node.kids) {
      leavesOf(kid, out);
    }
  }
  return out;
}

/** The tree drawn when none was kept: one empty group, `p0`, the server's and the client's alike. */
export const blankWorkspace = (): WorkspaceV1 => ({
  v: 1,
  root: { t: "l", id: "p0", tabs: [], active: null },
  focusedLeaf: "p0",
  ctx: {},
});

/**
 * Puts a tab in a group's strip if it is not there yet: just after the tab
 * in front, which it was opened from, else (the board in front) at the end.
 */
export function placeIn(leaf: LeafNode, tab: string): void {
  if (leaf.tabs.includes(tab)) {
    return;
  }
  const from = leaf.active;
  const at = from ? leaf.tabs.indexOf(from) : -1;
  if (!from || at === -1) {
    leaf.tabs.push(tab);
    leaf.opened = null;
    return;
  }
  leaf.tabs.splice(at + 1, 0, tab);
  leaf.opened = { id: tab, from };
}

/** Puts a tab in front of its group; any other tab than the one just opened forgets its opener. */
export function showIn(leaf: LeafNode, tab: string | null): void {
  if (leaf.opened && leaf.opened.id !== tab) {
    leaf.opened = null;
  }
  leaf.active = tab;
}

/** The group the keyboard is in: the one the tree names, else its first. */
export function focusedIn(tree: WorkspaceV1): LeafNode {
  const leaves = leavesOf(tree.root);
  return leaves.find((leaf) => leaf.id === tree.focusedLeaf) ?? leaves[0];
}

/**
 * Every group that holds tabs with none in front shows its first: on a wide
 * screen there is no home in the detail area, so a group left showing
 * nothing would draw blank beside the others. The tabs it put in front.
 */
export function fillGroupsIn(tree: WorkspaceV1): string[] {
  const filled: string[] = [];
  for (const leaf of leavesOf(tree.root)) {
    if (leaf.active === null && leaf.tabs.length > 0) {
      showIn(leaf, leaf.tabs[0]);
      filled.push(leaf.tabs[0]);
    }
  }
  return filled;
}

/**
 * A tab the reader did not pick put in front (a wide screen's landing): in
 * the group that holds it, else the focused one, which takes the focus.
 */
export function landIn(tree: WorkspaceV1, tab: string): void {
  const leaf =
    leavesOf(tree.root).find((one) => one.tabs.includes(tab)) ??
    focusedIn(tree);
  placeIn(leaf, tab);
  showIn(leaf, tab);
  tree.focusedLeaf = leaf.id;
}

/* ── The tree's algebra ───────────────────────────────────────────────
   Every arrangement of groups is one of these few changes to a tree, held
   in a `{ root }` the caller owns: the workspace's conversations
   (workspace.svelte.ts). The caller keeps its own rules
   beside them (what may be split, what is asked of the hub as it enters,
   where its URL goes); the shape of a split, a move and a close is one. */

/** What holds a tree: its root, which a change may replace. */
export interface TreeHolder {
  root: PaneNode;
}

/** An edge of a group a drop splits it against. */
export type SplitEdge = "left" | "right" | "top" | "bottom";

/** Ids for a tree's new nodes, `prefix` first, unique in this page. */
export function nodeIds(prefix: string): () => string {
  let seq = 0;
  return () => {
    const id = `${prefix}${Date.now().toString(36)}${seq.toString(36)}`;
    seq += 1;
    return id;
  };
}

/** The branch holding a node, or `null` for the root. */
function parentIn(node: PaneNode, target: PaneNode): BranchNode | null {
  if (node.t === "l") {
    return null;
  }
  if (node.kids.includes(target)) {
    return node;
  }
  for (const kid of node.kids) {
    const found = parentIn(kid, target);
    if (found) {
      return found;
    }
  }
  return null;
}

/** Puts `next` where `old` sits in the tree `holder` holds. */
function replaceIn(holder: TreeHolder, old: PaneNode, next: PaneNode): void {
  const parent = parentIn(holder.root, old);
  if (!parent) {
    holder.root = next;
    return;
  }
  parent.kids[parent.kids.indexOf(old)] = next;
}

/** Even shares, so a fresh split lands down the middle. */
const evenly = (count: number): number[] =>
  Array.from({ length: count }, () => 100 / count);

/** A tab that left a group takes the group's opener with it, as the tab opened or the one it came from. */
export function forgetIn(leaf: LeafNode, tab: string): void {
  if (leaf.opened?.id === tab || leaf.opened?.from === tab) {
    leaf.opened = null;
  }
}

/** A tab taken out of its group to stand in another: the group shows its first tab if it was in front. */
function takeOutOf(leaf: LeafNode, tab: string): void {
  leaf.tabs.splice(leaf.tabs.indexOf(tab), 1);
  forgetIn(leaf, tab);
  if (leaf.active === tab) {
    showIn(leaf, leaf.tabs[0] ?? null);
  }
}

/**
 * Puts a tree back into a shape the renderer can trust, after any change.
 *
 * Three rules, each of which exists because the alternative renders something
 * absurd: a branch with one child is a split with nothing to split against; a
 * group holding nothing is a pane with no tab strip and no content; and a size
 * list that has come loose from its children makes paneforge lay out against
 * a length it no longer has.
 *
 * `root`, the tree's own root, is the exception to the empty-group rule
 * where the caller keeps it (the workspace: a workspace with nothing open is
 * not broken, it is the fleet board). Null: nothing is left.
 */
export function normalized(
  node: PaneNode,
  root: PaneNode | null
): PaneNode | null {
  if (node.t === "l") {
    return node.tabs.length > 0 || node === root ? node : null;
  }
  const kids = node.kids
    .map((kid) => normalized(kid, root))
    .filter((kid): kid is PaneNode => !!kid);
  if (kids.length === 0) {
    return null;
  }
  if (kids.length === 1) {
    return kids[0];
  }
  // A child that survived may have been promoted out of a branch of the same
  // direction; folding it in keeps `h(a, h(b, c))` from rendering as nested
  // groups when it means the same thing as `h(a, b, c)`.
  const flat: PaneNode[] = [];
  for (const kid of kids) {
    if (kid.t === "b" && kid.dir === node.dir) {
      flat.push(...kid.kids);
    } else {
      flat.push(kid);
    }
  }
  node.kids = flat;
  if (node.sizes.length !== flat.length) {
    node.sizes = evenly(flat.length);
  }
  return node;
}

/**
 * Splits group `target` at `edge` with a new group `made` holding `tab`,
 * which leaves the group it stood in first (a tab stands in one group).
 */
export function splitIn(
  holder: TreeHolder,
  target: LeafNode,
  edge: SplitEdge,
  tab: string,
  ids: { made: string; branch: string }
): LeafNode {
  const from = leavesOf(holder.root).find((leaf) => leaf.tabs.includes(tab));
  if (from) {
    takeOutOf(from, tab);
  }
  const made: LeafNode = { t: "l", id: ids.made, tabs: [tab], active: tab };
  const dir = edge === "left" || edge === "right" ? "h" : "v";
  const kids =
    edge === "left" || edge === "top" ? [made, target] : [target, made];
  replaceIn(holder, target, {
    t: "b",
    id: ids.branch,
    dir,
    sizes: evenly(2),
    kids,
  });
  return made;
}

/** Moves `tab` into group `target`, at `index` in its strip (its end where none), in front. */
export function moveIn(
  holder: TreeHolder,
  tab: string,
  target: LeafNode,
  index?: number
): void {
  const from = leavesOf(holder.root).find((leaf) => leaf.tabs.includes(tab));
  if (from) {
    takeOutOf(from, tab);
  }
  const at =
    index === undefined
      ? target.tabs.length
      : Math.max(0, Math.min(index, target.tabs.length));
  target.tabs.splice(at, 0, tab);
  showIn(target, tab);
}

/** Moves `tab` to `index` within its own group's strip; false where the group holds no such tab. */
export function reorderIn(leaf: LeafNode, tab: string, index: number): boolean {
  const at = leaf.tabs.indexOf(tab);
  if (at === -1) {
    return false;
  }
  leaf.tabs.splice(at, 1);
  leaf.tabs.splice(Math.max(0, Math.min(index, leaf.tabs.length)), 0, tab);
  return true;
}

/** The branch `branchId` of a tree, or null. */
function branchIn(node: PaneNode, branchId: string): BranchNode | null {
  if (node.t === "l") {
    return null;
  }
  if (node.id === branchId) {
    return node;
  }
  for (const kid of node.kids) {
    const found = branchIn(kid, branchId);
    if (found) {
      return found;
    }
  }
  return null;
}

/** Records the shares paneforge laid branch `branchId` out at; false where the branch is gone or has another count of children. */
export function resizeIn(
  node: PaneNode,
  branchId: string,
  sizes: number[]
): boolean {
  const branch = branchIn(node, branchId);
  if (!branch || branch.sizes.length !== sizes.length) {
    return false;
  }
  branch.sizes = sizes;
  return true;
}

/** How much of the grid's width group `leafId` has at the tree's own shares, 0 to 1: the whole where no branch round it stands side by side; null where the tree holds no such group. */
export function widthShare(node: PaneNode, leafId: string): number | null {
  if (node.t === "l") {
    return node.id === leafId ? 1 : null;
  }
  for (const [at, kid] of node.kids.entries()) {
    const inside = widthShare(kid, leafId);
    if (inside !== null) {
      return node.dir === "h"
        ? (inside * (node.sizes[at] ?? 100 / node.kids.length)) / 100
        : inside;
    }
  }
  return null;
}
