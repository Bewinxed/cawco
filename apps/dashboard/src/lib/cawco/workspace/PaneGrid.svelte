<script lang="ts" module>
  import type { GridView } from "./grid-view.svelte";

  /**
   * A tree of groups as PaneGrid draws it: the workspace's conversations
   * (SessionSurface), a conversation's own views (session-side
   * SessionViews). Each keeps its tree and its rules; the grid draws it,
   * its splits' motion, and the shares paneforge lays out, written back.
   */
  export interface PaneGridModel {
    /**
     * The grid stands as the deck on a narrow screen (the workspace's): before
     * the page has asked the narrow line, the groups but the focused one are
     * put away by the stylesheet there.
     */
    deck: boolean;
    /** The group the keyboard is in. */
    readonly focusedLeafId: string;
    /** The narrowest a group stands at, in percent of its branch. */
    minSize: number;
    /** A divider taken (true) or let go (false) by the person's hand. */
    ondrag?: (dragging: boolean) => void;
    /** The shares paneforge laid branch `branchId` out at. */
    resize: (branchId: string, sizes: number[]) => void;
    /** Whether group `leafId` is the one a split just made: true once, to grow it in. */
    takeFresh: (leafId: string) => boolean;
    /** What the tree is drawing (GridView): a closed split still collapsing. */
    view: GridView;
  }
</script>

<script lang="ts">
  import { type Snippet, tick } from "svelte";
  /**
   * The grid: a tree of splits, drawn recursively.
   *
   * A branch is a paneforge `PaneGroup` running along one axis; a leaf is a
   * group of tabs. Nesting is the whole mechanism — a horizontal group whose
   * child is a vertical group IS an L-shaped layout, so there is no separate
   * concept of a "layout" to keep in step with the tree. What the reader
   * arranges and what gets stored are the same shape.
   *
   * Sizes are written back through `onLayoutChange` rather than left to
   * paneforge's own `autoSaveId`. Two stores for one fact drift: paneforge
   * would keep sizes under a key of its own that survives a tree mutation
   * which reshapes the group, and then apply the old numbers to new children.
   */
  import * as Resizable from "#lib/components/ui/resizable/index.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { screenLine } from "#lib/platform/screen-line.svelte.js";
  import Self from "./PaneGrid.svelte";
  import { type LeafNode, leavesOf, type PaneNode } from "./tree";

  let {
    node,
    grid,
    leaf: drawGroup,
    nested = false,
  }: {
    node: PaneNode;
    grid: PaneGridModel;
    /** A group, as its tree draws one. */
    leaf: Snippet<[LeafNode]>;
    nested?: boolean;
  } = $props();

  /**
   * One motion for a split opening and closing (--duration-slow,
   * --ease-in-out), on paneforge's own `flex-grow`, the share of the room a
   * group has: the drop's picture, half the group, becomes the group, and
   * closing is the same run backwards.
   *
   * Opening: the new group grows in from the edge it was made at and the
   * groups beside it give the room up. It starts in the flush that drew the
   * group, before its first frame paints, so that frame is already the
   * motion's first. The shares are `node.sizes`, what paneforge was told to
   * draw.
   *
   * Closing: the tree has already lost the group, but the grid goes on
   * drawing it as it was (`ghost`: the same groups in the same boxes, none
   * rebuilt) while the leaving group's share, in whichever branch it was,
   * runs to nothing and the rest grow into the room. Then it draws the tree
   * as it now is. Both run from the shares as they stand, read off the
   * boxes, so a close that comes while a split is still opening carries on
   * from where the groups are.
   */
  const ALL = 100;

  let group = $state<HTMLElement | null>(null);
  /** The root draws what the grid view says (a closed split is still drawn while it collapses); the groups inside draw what the root gives them. */
  const ghost = $derived(grid.view.ghost);
  const drawn = $derived(nested ? node : grid.view.drawn);
  /** paneforge's group, for a layout its tree is given from outside a drag. */
  let paneGroup = $state<{
    getLayout: () => number[];
    setLayout: (layout: number[]) => void;
  }>();
  /**
   * The tree is the layout's source: shares it is given from outside a drag
   * (a view tree fitted to what its views hold, views-tree.svelte.ts) are
   * laid out, where paneforge reads `defaultSize` only as the group is
   * made. Shares paneforge wrote back itself are already its layout.
   */
  $effect(() => {
    const sizes = drawn.t === "b" ? drawn.sizes : null;
    const pane = paneGroup;
    if (!(sizes && pane) || ghost) {
      return;
    }
    const now = pane.getLayout();
    if (
      now.length === sizes.length &&
      sizes.some((size, at) => Math.abs(size - (now[at] ?? 0)) > 0.5)
    ) {
      pane.setLayout(sizes);
    }
  });
  /**
   * The group this grid draws, as it last was one: the node turns into a
   * branch in place when the root group is split (workspace `replace`),
   * and in the flush that takes the group's PaneLeaf down, what reads that
   * group from roots of their own (its composer, OwnRoot, reading its tray
   * rows) is still read before the `{#if}` below lets the PaneLeaf go.
   * Handed the branch, it read a group's tabs off a branch, which has none
   * (`leaf.tabs.flatMap` of undefined): the first split of every page threw
   * and the workspace stopped. A group's PaneLeaf only ever reads a group.
   */
  let wasLeaf: LeafNode | null = null;
  const leaf = $derived.by(() => {
    if (drawn.t === "l") {
      wasLeaf = drawn;
    }
    return wasLeaf;
  });
  /**
   * The server's paint, before the page has asked the narrow line
   * (screen-line.svelte.ts): on its narrow side the grid stands as the deck
   * the page will draw there, the focused group alone filling the surface
   * with its own tabs, the others and the dividers put away by the
   * stylesheet; on its wide side, the grid.
   */
  const sides = $derived(grid.deck && screenLine.narrow === null);
  /** Whether a child of this branch holds the focused group. */
  const holdsFocus = (kid: PaneNode): boolean =>
    leavesOf(kid).some((one) => one.id === grid.focusedLeafId);

  /** Where this branch's boxes are going, when a group of it left. */
  const leaving = $derived(ghost?.changes.get(drawn.id) ?? null);

  /** The groups' boxes, in order. */
  const panesOf = (el: HTMLElement) => [
    ...el.querySelectorAll<HTMLElement>(":scope > [data-pane]"),
  ];

  /** The run each box is on, and between which shares. */
  const moving = new WeakMap<
    HTMLElement,
    { from: number; run: Animation; to: number }
  >();

  /** Runs each box from one share to another. */
  function grow(panes: HTMLElement[], from: number[], to: number[]) {
    return panes.map((pane, i) => {
      const run = pane.animate(
        [{ flexGrow: `${from[i]}` }, { flexGrow: `${to[i]}` }],
        {
          duration: dur("--duration-slow"),
          easing: ease("--ease-in-out"),
          fill: "forwards",
        }
      );
      moving.set(pane, { from: from[i], to: to[i], run });
      return run;
    });
  }

  /**
   * A box's share where it stands: along the run it is on (the eased
   * progress of the animation itself: a computed style read in the middle of
   * a busy frame still says where the run began), else the share it was
   * given.
   */
  function shareOf(pane: HTMLElement): number {
    const on = moving.get(pane);
    if (on) {
      const progress = on.run.effect?.getComputedTiming().progress ?? 1;
      return on.from + (on.to - on.from) * progress;
    }
    return Number.parseFloat(getComputedStyle(pane).flexGrow);
  }

  $effect(() => {
    const el = group;
    const to = leaving;
    if (!(el && to)) {
      return;
    }
    const { id } = drawn;
    const panes = panesOf(el);
    const from = panes.map(shareOf);
    for (const pane of panes) {
      for (const running of pane.getAnimations()) {
        running.cancel();
      }
    }
    const runs = grow(panes, from, to);
    let live = true;
    Promise.all(runs.map((run) => run.finished)).then(
      async () => {
        if (!live) {
          return;
        }
        grid.view.finish(id);
        await tick();
        for (const run of runs) {
          run.cancel();
        }
      },
      () => {
        /* cancelled by a change: the grid draws what is true now */
      }
    );
    return () => {
      live = false;
    };
  });

  $effect(() => {
    const el = group;
    if (!el || node.t !== "b" || ghost) {
      return;
    }
    const made = node.kids.findIndex((kid) => grid.takeFresh(kid.id));
    if (made < 0 || !motionOk.current) {
      return;
    }
    const to = [...node.sizes];
    const room = ALL - to[made];
    const from = to.map((share, i) => (i === made ? 0 : (share * ALL) / room));
    const runs = grow(panesOf(el), from, to);
    Promise.all(runs.map((run) => run.finished)).then(
      () => {
        for (const run of runs) {
          run.cancel();
        }
      },
      () => {
        /* a close took it over, from where the boxes stand */
      }
    );
  });
</script>

{#if drawn.t === "l"}
  {#if leaf}
    {@render drawGroup(leaf)}
  {/if}
{:else}
  <Resizable.PaneGroup
    data-grid-group
    direction={drawn.dir === "h" ? "horizontal" : "vertical"}
    onLayoutChange={(sizes) => {
      if (!ghost) {
        grid.resize(drawn.id, sizes);
      }
    }}
    bind:ref={group}
    bind:this={paneGroup}
  >
    {#each drawn.kids as kid, i (kid.id)}
      {#if i > 0}
        <!-- The divider is a hairline that thickens only under a pointer that
             is actually going to grab it — structure at rest, an affordance
             on approach. -->
        <Resizable.Handle
          look="grid"
          narrowAway={sides}
          onDraggingChange={grid.ondrag}
        />
      {/if}
      <!-- paneforge sizes a pane with flex-basis and leaves its INSIDE to the
           consumer, so without this the group inside collapses to the height
           of its own chrome — a strip and a header with nothing under them. -->
      <!-- The groups either side of a divider paneforge holds from the
           keyboard: a drag tracks the pointer 1:1, but a step from the
           keyboard (paneforge marks its divider `keyboard` while it holds
           focus) is a jump, so the groups either side tween to it at the
           control tier. -->
      <Resizable.Pane
        data-slot="grid-pane"
        defaultSize={drawn.sizes[i] ?? 100 / drawn.kids.length}
        look="grid"
        minSize={grid.minSize}
        narrowAway={sides && !holdsFocus(kid)}
      >
        <Self {grid} leaf={drawGroup} nested node={kid} />
      </Resizable.Pane>
    {/each}
  </Resizable.PaneGroup>
{/if}
