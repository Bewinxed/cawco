/**
 * How the Session tab of a conversation's own pane arranges its views (the
 * owner, 2026-12-12: "each item inside here must be a paneforge subpane so
 * the user can rearrange if they want"): on the workspace's own tree
 * (workspace/tree.ts), its groups split, joined and resized as the
 * workspace's are, drawn by its grid (PaneGrid) and dropped into by its
 * drag (dnd.svelte.ts `treeDropTarget`). What the session made stands on
 * top, its plan under it; Delegates is pinned at the end (the owner: "i
 * think delegates should be pinned to end too"), so it is no tab of the
 * tree: it stands under it, resizing against it, kept beside it as its
 * share. One arrangement for every conversation, the person's own: one
 * localStorage document whose every write sends its copy to the server
 * (prefs.ts `KEPT`), so the first paint draws it as the page will.
 */

import type { Edge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/types";
import { z } from "zod";
import { keepPrefs } from "#lib/platform/prefs.js";
import { parseJson, store, stored } from "#lib/platform/storage.js";
import { drawnFrom } from "../kept.svelte";
import type { DropTree } from "../workspace/dnd.svelte";
import { GridView } from "../workspace/grid-view.svelte";
import type { PaneGridModel } from "../workspace/PaneGrid.svelte";
import {
  branchIn,
  isTree,
  type LeafNode,
  leavesOf,
  moveIn,
  nodeIds,
  normalized,
  type PaneNode,
  showIn,
  splitIn,
  type TreeHolder,
} from "../workspace/tree";

const KEY = "cawco-session-views";

/** The views the tree arranges, top first by default. */
const TREE_VIEWS = ["made", "plan"] as const;
export type TreeView = (typeof TREE_VIEWS)[number];
/** Every view of the Session tab, the pinned one last. */
export type SessionView = TreeView | "delegates";

const isTreeView = (tab: string): tab is TreeView =>
  (TREE_VIEWS as readonly string[]).includes(tab);

/**
 * How near a laid-out share stands to the one the tab gave it and still is
 * the one given, in percent: paneforge rounds a layout it applies.
 */
const GIVEN = 0.5;

/** A drag of a view by its head (dnd.svelte.ts `dragTab`). */
export const VIEW_DRAG = "cawco/view";

/** Delegates' share of the tab's height where none is kept, in percent. */
const PIN_SHARE = 30;

interface KeptViews {
  /**
   * The person has arranged the tab: resized a divider, or moved a view.
   * Until then the tab fits its views to what they hold (`ViewsTree.fit`).
   */
  hand?: true;
  /** Delegates' share of the tab's height, in percent. */
  pin: number;
  root: PaneNode;
  v: 1;
}

const defaultViews = (): KeptViews => ({
  v: 1,
  pin: PIN_SHARE,
  root: {
    t: "b",
    id: "v-root",
    dir: "v",
    sizes: [60, 40],
    kids: [
      { t: "l", id: "v-made", tabs: ["made"], active: "made" },
      { t: "l", id: "v-plan", tabs: ["plan"], active: "plan" },
    ],
  },
});

/** Every view stands in the tree once, and nothing else does. */
const holdsEach = (root: PaneNode): boolean => {
  const tabs = leavesOf(root).flatMap((leaf) => leaf.tabs);
  return (
    tabs.length === TREE_VIEWS.length &&
    TREE_VIEWS.every((view) => tabs.includes(view))
  );
};

const KeptShape = z.object({
  v: z.literal(1),
  hand: z.literal(true).optional(),
  pin: z.number().positive().max(100),
  root: z.custom<PaneNode>(isTree),
});

/** A kept arrangement, whole, or the default where none is kept or it no longer holds each view once. */
function keptOf(raw: string | null): KeptViews {
  const kept = parseJson(raw, KeptShape.nullable(), null);
  return kept && holdsEach(kept.root) ? kept : defaultViews();
}

/** This browser's own arrangement, read once and written through. */
const own = $state<KeptViews>(keptOf(stored("local", KEY)));

/** The arrangement drawn: the server's copy while the first paint holds, then this browser's. */
const kept = (): KeptViews => drawnFrom(KEY, own, keptOf);

function save(): void {
  const raw = JSON.stringify(own);
  store("local", KEY, raw);
  keepPrefs({ [KEY]: raw });
}

const nodeId = nodeIds("v");
/** The group a split just made: the grid grows it in once. */
let fresh: string | null = null;
let focused = "v-made";

/** Settles the tree after a change, and keeps it: the person's arrangement from now on. */
function settle(): void {
  own.root = normalized(own.root, null) ?? defaultViews().root;
  own.hand = true;
  save();
}

const leafIn = (holder: TreeHolder, leafId: string): LeafNode | null =>
  leavesOf(holder.root).find((leaf) => leaf.id === leafId) ?? null;

/**
 * The tree as it is drawn for the views that have anything to show: a
 * group's empty views left out, a group with none left out, a split with
 * one child left standing as that child. Never written back: the
 * arrangement keeps each view's place for when it has something again.
 */
function shownOf(
  node: PaneNode,
  shows: (view: TreeView) => boolean
): PaneNode | null {
  if (node.t === "l") {
    const tabs = node.tabs.filter((tab) => isTreeView(tab) && shows(tab));
    if (tabs.length === 0) {
      return null;
    }
    const active =
      node.active && tabs.includes(node.active) ? node.active : tabs[0];
    return { ...node, tabs, active };
  }
  const standing: { kid: PaneNode; size: number }[] = [];
  node.kids.forEach((kid, at) => {
    const drawn = shownOf(kid, shows);
    if (drawn) {
      standing.push({ kid: drawn, size: node.sizes[at] ?? 0 });
    }
  });
  if (standing.length === 0) {
    return null;
  }
  if (standing.length === 1) {
    return standing[0].kid;
  }
  const total = standing.reduce((sum, one) => sum + one.size, 0) || 1;
  return {
    ...node,
    kids: standing.map((one) => one.kid),
    sizes: standing.map((one) => (one.size / total) * 100),
  };
}

/**
 * The tab's shares fitted to what its views hold, in percent: the tree's
 * top branch (Files over Plan) and Delegates' pin under it.
 */
export interface ViewsFit {
  files: number;
  pin: number;
  plan: number;
}

/** The kept tree as one pane draws it, given which views have anything to show. */
export class ViewsTree {
  readonly #shows: (view: TreeView) => boolean;
  /** The tree drawn: the kept one, its empty views left out; null with nothing in it. */
  readonly shown: PaneNode | null;
  /**
   * The shares fitted to what the views hold (SessionViews), drawn while
   * the person has not arranged the tab; null before they are read.
   */
  fit = $state<ViewsFit | null>(null);

  /** The tab stands as fitted: the person has not arranged it. */
  get fitted(): boolean {
    return kept().hand !== true;
  }

  constructor(shows: (view: TreeView) => boolean) {
    this.#shows = shows;
    this.shown = $derived.by(() => {
      const drawn = shownOf(kept().root, shows);
      const { fit } = this;
      // Fitted, the default's Files over Plan stand at their fitted shares.
      return this.fitted &&
        fit &&
        drawn?.t === "b" &&
        drawn.dir === "v" &&
        drawn.kids.length === 2
        ? { ...drawn, sizes: [fit.files, fit.plan] }
        : drawn;
    });
    const empty: LeafNode = { t: "l", id: "v-none", tabs: [], active: null };
    const view = new GridView(() => this.shown ?? empty);
    this.grid = {
      view,
      resize: (branchId, sizes) => this.#resize(branchId, sizes),
      takeFresh: (leafId) => {
        if (fresh !== leafId) {
          return false;
        }
        fresh = null;
        return true;
      },
      get focusedLeafId() {
        return focused;
      },
      get leaves() {
        return leavesOf(view.drawn);
      },
      minSize: 15,
      deck: false,
    };
  }

  /** Delegates' share of the tab's height, in percent: fitted, or as the person left it. */
  get pin(): number {
    const { fit } = this;
    return this.fitted && fit ? fit.pin : kept().pin;
  }

  /**
   * The tab becomes the person's: what it stood at as fitted is kept as
   * theirs, so nothing moves but the divider they moved.
   */
  #claim(): void {
    const { fit } = this;
    if (this.fitted && fit) {
      own.pin = fit.pin;
      if (own.root.t === "b" && own.root.kids.length === 2) {
        own.root.sizes = [fit.files, fit.plan];
      }
    }
    own.hand = true;
  }

  /**
   * Delegates' share as paneforge laid it out: kept when it is not the
   * share the tab gave it (a fit, the kept one), which only the person's
   * hand makes, by pointer or by key.
   */
  keepPin(share: number): void {
    if (Math.abs(share - this.pin) < GIVEN) {
      return;
    }
    this.#claim();
    own.pin = share;
    save();
  }

  /** The tree as PaneGrid draws it. */
  readonly grid: PaneGridModel;

  /**
   * The shares paneforge laid a drawn branch out at, written back to the
   * kept one: a view left out keeps its share, the views drawn share the
   * rest as they were laid out.
   */
  #resize(branchId: string, sizes: number[]): void {
    // The shares the tab gave the branch (a fit, the kept ones) laid out
    // as given keep nothing; any other is the person's, by pointer or key.
    const given = this.shown ? branchIn(this.shown, branchId) : null;
    if (
      given &&
      given.sizes.length === sizes.length &&
      given.sizes.every((size, at) => Math.abs(size - (sizes[at] ?? 0)) < GIVEN)
    ) {
      return;
    }
    this.#claim();
    const branch = branchIn(own.root, branchId);
    if (!branch) {
      return;
    }
    const drawn: number[] = [];
    branch.kids.forEach((kid, at) => {
      if (shownOf(kid, this.#shows)) {
        drawn.push(at);
      }
    });
    if (drawn.length !== sizes.length) {
      return;
    }
    const room = drawn.reduce((sum, at) => sum + (branch.sizes[at] ?? 0), 0);
    const next = [...branch.sizes];
    drawn.forEach((at, i) => {
      next[at] = ((sizes[i] ?? 0) / 100) * room;
    });
    if (
      next.every((size, at) => Math.abs(size - (branch.sizes[at] ?? 0)) < 0.01)
    ) {
      return;
    }
    branch.sizes = next;
    save();
  }

  /** A view's group put in front of it. */
  show(leafId: string, view: TreeView): void {
    const leaf = leafIn(own, leafId);
    if (leaf?.tabs.includes(view)) {
      showIn(leaf, view);
      focused = leafId;
      save();
    }
  }

  /** The tree as a view's drag drops into it. */
  readonly drops: DropTree = {
    read: (data) =>
      data.kind === VIEW_DRAG &&
      typeof data.tab === "string" &&
      isTreeView(data.tab)
        ? {
            tab: data.tab,
            from: typeof data.from === "string" ? data.from : null,
          }
        : null,
    tabsIn: (leafId) => leafIn(own, leafId)?.tabs.length ?? 0,
    drop: (leafId: string, edge: Edge | null, tab: string) =>
      this.#drop(leafId, edge, tab),
  };

  #drop(leafId: string, edge: Edge | null, tab: string): void {
    const target = leafIn(own, leafId);
    if (!target) {
      return;
    }
    if (edge) {
      const from = leavesOf(own.root).find((leaf) => leaf.tabs.includes(tab));
      // Split against its own only view: nothing would be left beside it.
      if (from === target && target.tabs.length < 2) {
        return;
      }
      const made = splitIn(own, target, edge, tab, {
        made: nodeId(),
        branch: nodeId(),
      });
      fresh = made.id;
      focused = made.id;
    } else if (!target.tabs.includes(tab)) {
      moveIn(own, tab, target);
      focused = target.id;
    }
    settle();
  }
}
