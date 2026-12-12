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
     * The grid stands as the deck where the page shows one group at a time
     * (the workspace's, `layoutPolicy.deck`): before the page has asked the
     * narrow line, the groups but the focused one are put away by the
     * stylesheet there. A grid that is never a deck is always the grid.
     */
    deck: boolean;
    /** The group the keyboard is in. */
    readonly focusedLeafId: string;
    /** Its groups in order, as the deck stacks them. */
    readonly leaves: readonly LeafNode[];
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

  /** Where a group stands as its grid draws it, for the group to draw itself. */
  export interface GroupPlace {
    /** The grid stands as the deck, and this group is one of its cards. */
    deck: boolean;
    /** Its card is the deck's focused one, or one beside it. */
    near: boolean;
    /** The server's paint stands: the grid drawn on its wide side, the deck on its narrow one (`sides`). */
    sides: boolean;
  }
</script>

<script lang="ts">
  import { type Snippet, tick, untrack } from "svelte";
  import { fromAction } from "svelte/attachments";
  import type { TransitionConfig } from "svelte/transition";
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
  import { edgeVariants } from "#lib/components/ui/elevated/index.js";
  import * as Resizable from "#lib/components/ui/resizable/index.js";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import { whenIdle } from "#lib/platform/idle-build.svelte.js";
  import {
    dur,
    ease,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { screenLine } from "#lib/platform/screen-line.svelte.js";
  import { createDeck, deckLift, deckRest } from "./deck.svelte";
  import { layoutPolicy } from "./layout-policy.svelte";
  import Self from "./PaneGrid.svelte";
  import { swiping, whenStill } from "./swiping.svelte";
  import { type LeafNode, leavesOf, type PaneNode } from "./tree";

  let {
    node,
    grid,
    leaf: drawGroup,
    nested = false,
  }: {
    node: PaneNode;
    grid: PaneGridModel;
    /** A group, as its tree draws one, and where it stands (`GroupPlace`). */
    leaf: Snippet<[LeafNode, GroupPlace]>;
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
  /** paneforge's group, for a layout its tree is given from outside a drag. */
  let paneGroup = $state<{
    getLayout: () => number[];
    setLayout: (layout: number[]) => void;
  }>();
  /** The root draws what the grid view says (a closed split is still drawn while it collapses); the groups inside draw what the root gives them. */
  const ghost = $derived(grid.view.ghost);
  const drawn = $derived(nested ? node : grid.view.drawn);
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
   * stylesheet; on its wide side, the grid. A workspace of one group stays
   * the grid on the narrow side once the page has asked (SessionSurface),
   * the group drawing its own tabs there, as it did in the server's paint.
   */
  const sides = $derived(grid.deck && screenLine.narrow === null);
  /**
   * THE DECK IS THIS TREE. Where a phone (or a tablet as its `ipad` choice
   * says) shows one group at a time, the groups the server painted stay:
   * every group's card is drawn round it in every mode, a box of no layout
   * of its own (`contents`) on the grid and while the server's paint stands,
   * and the deck's card on the deck, parked by its distance from the focused
   * group, with the branches and their dividers put out of the layout
   * (`contents`, hidden). Two fingers move between them (deck.svelte.ts).
   * Drawn by a deck component of its own once the page had asked its line,
   * every group was built again after the first paint, its tabs and its
   * composer with it. Null while the server's paint stands.
   */
  const deck = $derived(
    grid.deck && !firstRender.held ? layoutPolicy.deck : null
  );
  const stack = createDeck(
    () => [...grid.leaves],
    () => grid.focusedLeafId
  );
  const stackAction = fromAction(stack.action);
  /** A group's place in the deck from `focus` (the deck's `data-delta`, from the focused one); none for a group the tree no longer holds. */
  const deltaOf = (
    id: string,
    focus: string = grid.focusedLeafId
  ): number | null => {
    const index = grid.leaves.findIndex((one) => one.id === id);
    const focused = grid.leaves.findIndex((one) => one.id === focus);
    return index < 0 || focused < 0 ? null : index - focused;
  };
  // The deck as it last stood still (deck.svelte.ts `deckRest`), kept by
  // the root grid. A focus moved with no hand moving (a group chosen in the
  // rail) turns it before the flush that draws the move, in one pass. One a
  // hand moved gives the card landed on its input as the hand sets the deck
  // down (`landed`), and puts the card it left out of reach once the page
  // is idle (`focus`): the release frame restyles no group, and the outgoing
  // card's restyle is paid once nothing is moving.
  if (!nested && grid.deck) {
    $effect.pre(() => {
      const focus = grid.focusedLeafId;
      untrack(() => {
        if (deckRest.focus === focus) {
          return;
        }
        if (deckRest.focus === null || !swiping.now) {
          deckRest.focus = focus;
          deckRest.landed = focus;
          return;
        }
        whenStill(() => {
          deckRest.landed = grid.focusedLeafId;
          whenIdle(() => {
            deckRest.focus = grid.focusedLeafId;
          });
        });
      });
    });
  }
  /** The focused group as the deck last stood still. */
  const restFocus = $derived(deckRest.focus ?? grid.focusedLeafId);
  /** The group the deck was last set down on: its card takes input. */
  const landedFocus = $derived(deckRest.landed ?? grid.focusedLeafId);

  /** The page dots, and each dot, come and go as a fade at the control tier. */
  function fadeDots(_node: Element): TransitionConfig {
    return {
      duration: dur("--duration-fast"),
      easing: easeOut,
      css: (t) => `opacity: ${t}`,
    };
  }
  /** Whether a child of this branch holds the focused group. */
  const holdsFocus = (kid: PaneNode): boolean =>
    leavesOf(kid).some((one) => one.id === grid.focusedLeafId);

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

{#snippet tree()}
  {#if drawn.t === "l"}
    {#if leaf}
      {@const delta = deltaOf(leaf.id)}
      {@const restDelta = deltaOf(leaf.id, restFocus)}
      <!-- The deck's card (the deck's own markup, under "The deck is this
           tree" above): two boxes carry its two transforms, the outer the
           translate the deck writes and the stylesheet parks, the inner the
           lift's scale, whose shadow rides its ::before at a constant
           radius and only fades; the clip is a child so overflow: hidden
           does not cut the shadow. `visibility`, never `display`, for a
           card put away: a re-declared `visible` paints through a hidden
           ancestor. -->
      <div
        data-slot="pane-deck-card"
        class={deck === true
          ? "absolute inset-0 flex min-h-0 min-w-0 will-change-transform delta-minus-1:transform-(--park-up) delta-0:transform-(--park-here) delta-1:transform-(--park-down) data-card-hidden:pointer-events-none data-card-hidden:invisible"
          : "contents"}
        data-card-hidden={(deck === true &&
          (delta === null || Math.abs(delta) > 1)) ||
          undefined}
        data-deck-card={leaf.id}
        data-delta={delta ?? undefined}
        inert={deck === true &&
          leaf.id !== landedFocus &&
          leaf.id !== restFocus}
      >
        <div
          data-pane-lift
          data-lifted={(deck === true && deckLift.on) || undefined}
          class={deck === true
            ? [
                "relative flex min-h-0 min-w-0 flex-auto rounded-none transform-(--lift-rest) will-change-transform motion-safe:transition-[transform,border-radius] motion-safe:duration-(--duration-slow) motion-safe:ease-in-out motion-safe:data-lifted:corner-lift motion-safe:data-lifted:transform-(--lift-up) motion-safe:data-lifted:duration-(--duration-base) motion-safe:data-lifted:ease-out motion-reduce:transition-off before:pointer-events-none before:absolute before:inset-0 before:rounded-lg before:opacity-0 before:transition-[opacity] before:duration-(--duration-slow) before:ease-in-out before:will-change-opacity data-lifted:before:opacity-100 data-lifted:before:duration-(--duration-base) data-lifted:before:ease-out motion-reduce:before:transition-off",
                edgeVariants({ layer: "under" }),
              ]
            : "contents"}
          style:--lift-rest="scale(1)"
          style:--lift-up="scale(var(--press-scale))"
        >
          <div
            data-slot="clip"
            class={deck === true
              ? "flex min-h-0 min-w-0 flex-auto overflow-hidden rounded-inherit"
              : "contents"}
          >
            {@render drawGroup(leaf, {
              deck: deck === true,
              near:
                deck === true && restDelta !== null && Math.abs(restDelta) <= 1,
              sides,
            })}
          </div>
        </div>
      </div>
    {/if}
  {:else}
    <Resizable.PaneGroup
      data-grid-group
      deck={deck === true}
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
            deckAway={deck === true}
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
          deck={deck === true}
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
{/snippet}

{#if nested}
  {@render tree()}
{:else}
  <!-- The deck's ground, the lifted cards floating over it, its two
       fingers' own (deck.svelte.ts); a box of no layout of its own on the
       grid. Parked by delta: `--spacing-space-3` is `GAP` in deck.svelte.ts;
       keep them equal. -->
  <div
    data-slot="pane-grid"
    class={deck === true
      ? "relative flex min-h-0 min-w-0 flex-auto touch-pan-x touch-pan-y overflow-hidden"
      : "contents"}
    style:--park-up="translate3d(0, calc(-100% - var(--spacing-space-3)), 0)"
    style:--park-here="translate3d(0, 0, 0)"
    style:--park-down="translate3d(0, calc(100% + var(--spacing-space-3)), 0)"
    {@attach deck === true && stackAction}
  >
    {@render tree()}

    <!-- Graphite, never the accent: a page control is position, and the
         one loud colour in this product means a session is asking for
         something. The fades are on wrappers: the dots' own opacity is the
         lift's and the focus's, and a fade written over it would flash
         them in. -->
    {#if deck === true && grid.leaves.length > 1}
      <div
        aria-hidden="true"
        data-lifted={deckLift.on || undefined}
        class="pointer-events-none absolute top-1/2 right-space-3 z-5 -translate-y-1/2 opacity-0 transition-[opacity] duration-(--duration-fast) ease-out data-lifted:opacity-100"
      >
        <div class="flex flex-col gap-space-2" transition:fadeDots>
          {#each grid.leaves as one (one.id)}
            <span class="flex" transition:fadeDots>
              <span
                data-slot="dot"
                class="size-space-2 rounded-pill bg-tx-2 opacity-50 transition-[height,opacity] duration-(--duration-base) ease-out data-dot-on:h-space-4 data-dot-on:bg-tx data-dot-on:opacity-100 motion-reduce:transition-[opacity] motion-reduce:duration-(--duration-base)"
                data-dot-on={one.id === grid.focusedLeafId || undefined}
              ></span>
            </span>
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/if}
