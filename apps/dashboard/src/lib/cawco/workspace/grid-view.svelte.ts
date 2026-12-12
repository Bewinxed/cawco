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

import type { Attachment } from "svelte/attachments";
import { SvelteMap } from "svelte/reactivity";
import { motionOk } from "#lib/platform/motion/curves.svelte.js";
import { browser } from "$app/env";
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
 * one that just closed while its leaving group runs to nothing. One for the
 * workspace's grid (`gridView`), one for each pane of views
 * (session-side/views-tree.svelte.ts).
 */
export class GridView {
  /** What was last drawn, to tell what a change took away. */
  #was: PaneNode | null = null;
  #held: Ghost | null = null;
  #released = $state(0);
  #letGo = 0;
  /** The branches whose boxes have run to where they were going. */
  readonly #done = new Set<string>();
  /** The tree as it closed a group, while that group collapses; null otherwise. */
  readonly ghost: Ghost | null;
  /** The tree being drawn: the one read, or the one that just closed. */
  readonly drawn: PaneNode;

  constructor(read: () => PaneNode) {
    this.ghost = $derived.by((): Ghost | null => {
      // The grid draws the tree again once the ghost is let go.
      if (this.#released !== this.#letGo) {
        this.#letGo = this.#released;
        this.#held = null;
      }
      if (!browser) {
        return null;
      }
      const now = snapshot(read());
      const before = this.#was;
      this.#was = now;
      if (before && motionOk.current && signature(before) !== signature(now)) {
        this.#held = ghostOf(before, now);
        this.#done.clear();
      }
      return this.#held;
    });
    this.drawn = $derived<PaneNode>(this.ghost?.tree ?? read());
  }

  /** One branch's boxes have run; once every branch that lost a group has, draw the tree as it is. */
  finish(branchId: string): void {
    this.#done.add(branchId);
    if (this.#held && this.#done.size >= this.#held.changes.size) {
      this.#released += 1;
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
