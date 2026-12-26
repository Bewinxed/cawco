/**
 * What the grid is drawing, which is not always the workspace's tree: a
 * split that has just closed is still drawn, its leaving group on its way to
 * nothing, until its motion has run (PaneGrid). The top bar's columns, the
 * groups that take their strip from the bar, and the grid itself all read it
 * here, so they agree on the same tree in the same pass.
 *
 * Derived rather than set from an effect: a ghost set a step after the tree
 * would be drawn after it, and the groups rebuilt at their default shares.
 */

import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { SvelteMap } from "svelte/reactivity";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import {
  type BranchNode,
  type PaneNode,
  topLeaves,
  workspace,
} from "./workspace.svelte";

const ALL = 100;

/** The tree's shape as it stood: branches copied, groups themselves (they are keyed by id and carry their own tabs). */
function snapshot(node: PaneNode): PaneNode {
  if (node.t === "l") {
    return node;
  }
  return {
    t: "b",
    id: node.id,
    dir: node.dir,
    sizes: [...node.sizes],
    kids: node.kids.map(snapshot),
  };
}

const idsIn = (node: PaneNode, out = new Set<string>()): Set<string> => {
  out.add(node.id);
  if (node.t === "b") {
    for (const kid of node.kids) {
      idsIn(kid, out);
    }
  }
  return out;
};

const branchesIn = (
  node: PaneNode,
  out = new Map<string, BranchNode>()
): Map<string, BranchNode> => {
  if (node.t === "b") {
    out.set(node.id, node);
    for (const kid of node.kids) {
      branchesIn(kid, out);
    }
  }
  return out;
};

export interface Ghost {
  /**
   * Each branch that lost a group, and the share each of its boxes is going
   * to once the tree is drawn as it now is: nothing for the group that left.
   */
  changes: Map<string, number[]>;
  /** The tree as it was, drawn while the groups that left collapse. */
  tree: PaneNode;
}

/**
 * What a change took away, as the tree to go on drawing, or nothing when it
 * did anything else (added a group, rearranged): only a group leaving is
 * given a motion of its own.
 */
function ghostOf(before: PaneNode, now: PaneNode): Ghost | null {
  const nowIds = idsIn(now);
  const beforeIds = idsIn(before);
  for (const id of nowIds) {
    if (!beforeIds.has(id)) {
      return null;
    }
  }
  const nowBranches = branchesIn(now);
  /** Whether the group or anything under the branch is still in the tree. */
  const alive = (node: PaneNode): boolean =>
    nowIds.has(node.id) || (node.t === "b" && node.kids.some(alive));
  /** The box the kid (or what is left of it) is in, among the branch's kids as they now stand. */
  const nowIndex = (branch: BranchNode, kid: PaneNode): number => {
    const holds = (node: PaneNode): boolean =>
      node.id === kid.id ||
      (kid.t === "b" && kid.kids.some((inner) => idsIn(node).has(inner.id)));
    return branch.kids.findIndex(holds);
  };
  const changes = new Map<string, number[]>();
  for (const branch of branchesIn(before).values()) {
    if (branch.kids.every(alive)) {
      continue;
    }
    const grown = nowBranches.get(branch.id);
    const survivors = branch.kids.filter(alive);
    if (!grown && survivors.length !== 1) {
      return null;
    }
    changes.set(
      branch.id,
      branch.kids.map((kid) => {
        if (!alive(kid)) {
          return 0;
        }
        return grown ? (grown.sizes[nowIndex(grown, kid)] ?? 0) : ALL;
      })
    );
  }
  return changes.size > 0 ? { tree: before, changes } : null;
}

/** What the tree is made of, in order: a change of it is a group coming or going. */
function signature(node: PaneNode): string {
  return node.t === "l"
    ? node.id
    : `${node.id}${node.dir}(${node.kids.map(signature).join(",")})`;
}

/** The same groups in the same boxes at the same shares. */
function sameTree(a: PaneNode, b: PaneNode): boolean {
  if (a.id !== b.id) {
    return false;
  }
  if (a.t === "l" || b.t === "l") {
    return a.t === b.t;
  }
  return (
    a.dir === b.dir &&
    a.kids.length === b.kids.length &&
    a.sizes.every((size, i) => size === b.sizes[i]) &&
    a.kids.every((kid, i) => sameTree(kid, b.kids[i]))
  );
}

/**
 * Each group's box as it stands in the page, by its id, from the moment it
 * mounts (PaneLeaf, `gridView.box`). The top bar's columns observe these
 * (Shell `followPanes`): looked up in the document as the bar's effect ran,
 * a group the bar's column came before (the bar mounts ahead of the grid)
 * was never found, never observed, and its column stood where it was first
 * written through every rail drag, until a click ran the effect again.
 */
const boxes = new SvelteMap<string, HTMLElement>();

/**
 * What a tree of groups is drawing (PaneGrid): the tree `read` gives, or the
 * one that just closed while its leaving group runs to nothing: the
 * workspace's grid's (`gridView`).
 */
export class GridView {
  /**
   * The tree as the grid last stood at it, with no group on its way out:
   * what a change took away is told from it. Noted once it is drawn
   * (`stands`), never as the ghost is worked out, which Svelte may ask for
   * more than once, and with the tree from before a change too.
   */
  #stood = $state.raw<PaneNode | null>(null);
  /** The last ghost, with the two trees it stands between. */
  #last: { from: PaneNode; ghost: Ghost | null; to: string } | null = null;
  /** The branches of the ghost drawn whose boxes have run to where they were going. */
  #ran: { branches: Set<string>; ghost: Ghost } | null = null;
  readonly #read: () => PaneNode;
  /** The tree as it closed a group, while that group collapses; null otherwise. */
  readonly ghost: Ghost | null = $derived.by((): Ghost | null => {
    const from = this.#stood;
    if (!(from && motionOk.current)) {
      return null;
    }
    const now = snapshot(this.#read());
    const to = signature(now);
    if (signature(from) === to) {
      return null;
    }
    if (this.#last?.from !== from || this.#last.to !== to) {
      this.#last = { from, ghost: ghostOf(from, now), to };
    }
    return this.#last.ghost;
  });
  /** The tree being drawn: the one read, or the one that just closed. */
  readonly drawn: PaneNode = $derived.by(
    () => this.ghost?.tree ?? this.#read()
  );

  constructor(read: () => PaneNode) {
    this.#read = read;
  }

  /** The grid has drawn its tree: with nothing collapsing, it stands at it. Called in the grid's effect, which runs again as the tree changes. */
  stands(): void {
    if (this.ghost) {
      return;
    }
    const now = snapshot(this.#read());
    const from = untrack(() => this.#stood);
    if (!(from && sameTree(from, now))) {
      this.#stood = now;
    }
  }

  /** The grid is gone: a group that closes meanwhile has no box to collapse. */
  leaves(): void {
    this.#stood = null;
  }

  /** One branch's boxes have run; once every branch that lost a group has, draw the tree as it is. */
  finish(branchId: string): void {
    const { ghost } = this;
    if (!ghost) {
      return;
    }
    if (this.#ran?.ghost !== ghost) {
      this.#ran = { branches: new Set(), ghost };
    }
    const { branches } = this.#ran;
    branches.add(branchId);
    if (branches.size >= ghost.changes.size) {
      this.#stood = snapshot(this.#read());
    }
  }
}

const workspaceGrid = new GridView(() => workspace.root);
const tops = $derived(topLeaves(workspaceGrid.drawn));

/** The workspace's grid as it is drawn, and the groups the top bar carries. */
export const gridView = {
  /** The tree being drawn: the workspace's, or the one that just closed. */
  get drawn(): PaneNode {
    return workspaceGrid.drawn;
  },
  get ghost(): Ghost | null {
    return workspaceGrid.ghost;
  },
  /** The groups the top bar carries the tabs of. */
  get tops() {
    return tops;
  },
  /** A group's box, once it has mounted: read in an effect, it runs again as the box comes or goes. */
  boxOf(leafId: string): HTMLElement | undefined {
    return boxes.get(leafId);
  },
  /** Keeps a group's box (`boxOf`) for as long as it is mounted. */
  box(leafId: string): Attachment<HTMLElement> {
    return (node) => {
      boxes.set(leafId, node);
      return () => {
        if (boxes.get(leafId) === node) {
          boxes.delete(leafId);
        }
      };
    };
  },
  /** Whether a group takes its tabs from the top bar. */
  hosts(leafId: string): boolean {
    return tops.some((leaf) => leaf.id === leafId);
  },
  finish(branchId: string): void {
    workspaceGrid.finish(branchId);
  },
  /** The workspace's grid itself, as PaneGrid draws one. */
  grid: workspaceGrid,
};
