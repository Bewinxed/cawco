<script lang="ts" module>
  import type { GridView } from "./grid-view.svelte";

  /**
   * The workspace's tree of groups as PaneGrid draws it (SessionSurface):
   * the workspace keeps its tree and its rules; the grid draws it, its
   * splits' motion, and the shares paneforge lays out, written back.
   */
  export interface PaneGridModel {
    /** The group the keyboard is in. */
    readonly focusedLeafId: string;
    /** Its groups in order, as the deck stacks them. */
    readonly leaves: readonly LeafNode[];
    /** The narrowest a group stands at, in percent of its branch. */
    minSize: number;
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
    /** The server's paint stands: the grid drawn on its wide side, the deck on its narrow one (`sides`). */
    sides: boolean;
  }
</script>

<script lang="ts">
  import { type Snippet, untrack } from "svelte";
  import { fromAction } from "svelte/attachments";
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
  import { fades } from "#lib/platform/arrives.js";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import { whenIdle } from "#lib/platform/idle-build.svelte.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";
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
  /** The root draws what the grid view says (a closed split is still drawn while it collapses); the groups inside draw what the root gives them. */
  const ghost = $derived(grid.view.ghost);
  const drawn = $derived(nested ? node : grid.view.drawn);
  // What a closing group is told from: the tree as this grid has drawn it.
  $effect(() => {
    if (!nested) {
      grid.view.stands();
    }
  });
  $effect(() => {
    if (!nested) {
      return () => grid.view.leaves();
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
   * stylesheet; on its wide side, the grid. A workspace of one group stays
   * the grid on the narrow side once the page has asked (SessionSurface),
   * the group drawing its own tabs there, as it did in the server's paint.
   */
  const sides = $derived(screenLine.narrow === null);
  /**
   * THE DECK IS THIS TREE. Where a phone (or a tablet as its `ipad` choice
   * says) shows one group at a time, the groups the server painted stay:
   * every group's card is drawn round it in every mode, a box of no layout
   * of its own (`contents`) on the grid and while the server's paint stands,
   * and the deck's card on the deck, parked by its distance from the focused
   * group, with the branches and their dividers put out of the layout
   * (`contents`, hidden). Two fingers move between them (deck.svelte.ts).
   * While the server's paint stands the stylesheet says which it is
   * (`narrow:`), as it does which group shows: boxes that came only once the
   * page had asked its line were a change of `display` around everything in
   * the group, which WebKit builds again for it, its scrollers with it, and
   * a conversation flicked as its page loaded stopped dead there.
   * Drawn by a deck component of its own once the page had asked its line,
   * every group was built again after the first paint, its tabs and its
   * composer with it. Null while the server's paint stands.
   */
  const deck = $derived(firstRender.held ? null : layoutPolicy.deck);
  /** What a box of the deck is drawn as: `served` by the stylesheet's own side while the server's paint stands, `carded` on the deck, and no layout of its own on the grid. */
  const boxed = <T,>(served: string, carded: T): T | string => {
    if (deck === null) {
      return served;
    }
    return deck ? carded : "contents";
  };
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
  if (!nested) {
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

  /** Whether a child of this branch holds the focused group. */
  const holdsFocus = (kid: PaneNode): boolean =>
    leavesOf(kid).some((one) => one.id === grid.focusedLeafId);

  /** Where this branch's boxes are going, when a group of it left. */
  const leaving = $derived(ghost?.changes.get(drawn.id) ?? null);

  /** The groups' boxes, in order. */
  const panesOf = (el: HTMLElement) => [
    ...el.querySelectorAll<HTMLElement>(":scope > [data-pane]"),
  ];

  /**
   * The shares its boxes are on their way to, and where one that opens sets
   * out from, while a group opens or closes: drawn by each box's own style
   * (design.css `shares-room`) over the size paneforge writes on it. Rendered
   * with the boxes, never written after: a box styled once at its own size
   * has no room to open from.
   */
  let shares = $state.raw<{ from: number[]; to: number[] } | null>(null);
  let closing = false;
  $effect.pre(() => {
    const to = leaving;
    const now = node;
    const still = ghost;
    untrack(() => {
      if (to) {
        closing = true;
        shares = { from: to, to };
        return;
      }
      if (closing) {
        closing = false;
        shares = null;
      }
      if (now.t !== "b" || still) {
        return;
      }
      const made = now.kids.findIndex((kid) => grid.takeFresh(kid.id));
      if (made < 0 || !motionOk.current) {
        return;
      }
      const room = ALL - now.sizes[made];
      shares = {
        from: now.sizes.map((one, i) => (i === made ? 0 : (one * ALL) / room)),
        to: [...now.sizes],
      };
    });
  });
  // Once they are there, the boxes stand at paneforge's own sizes again: the
  // same, once a group that closed is let go.
  $effect(() => {
    const el = group;
    const mine = shares;
    if (!(el && mine)) {
      return;
    }
    const { id } = untrack(() => drawn);
    Promise.all(panesOf(el).map(styleRan)).then(() => {
      if (shares !== mine) {
        return;
      }
      shares = null;
      if (closing) {
        closing = false;
        grid.view.finish(id);
      }
    });
  });
</script>

{#snippet tree()}
  {#if drawn.t === "l"}
    {#if leaf}
      {const delta = $derived(deltaOf(leaf.id))}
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
        class={boxed(
          "contents narrow:absolute narrow:inset-0 narrow:flex narrow:min-h-0 narrow:min-w-0 narrow:will-change-transform narrow:transform-(--park-here)",
          "absolute inset-0 flex min-h-0 min-w-0 will-change-transform delta-minus-1:transform-(--park-up) delta-0:transform-(--park-here) delta-1:transform-(--park-down) data-card-hidden:pointer-events-none data-card-hidden:invisible"
        )}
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
          class={boxed(
            "contents narrow:relative narrow:flex narrow:min-h-0 narrow:min-w-0 narrow:flex-auto narrow:transform-(--lift-rest) narrow:will-change-transform",
            [
              "relative flex min-h-0 min-w-0 flex-auto rounded-none transform-(--lift-rest) will-change-transform motion-safe:transition-[transform,border-radius] motion-safe:duration-(--duration-slow) motion-safe:ease-in-out motion-safe:data-lifted:corner-lift motion-safe:data-lifted:transform-(--lift-up) motion-safe:data-lifted:duration-(--duration-base) motion-safe:data-lifted:ease-out motion-reduce:transition-off before:pointer-events-none before:absolute before:inset-0 before:rounded-lg before:opacity-0 before:transition-[opacity] before:duration-(--duration-slow) before:ease-in-out before:will-change-opacity data-lifted:before:opacity-100 data-lifted:before:duration-(--duration-base) data-lifted:before:ease-out motion-reduce:before:transition-off",
              edgeVariants({ layer: "under" }),
            ]
          )}
          style:--lift-rest="scale(1)"
          style:--lift-up="scale(var(--press-scale))"
        >
          <div
            data-slot="clip"
            class={boxed(
              "contents narrow:flex narrow:min-h-0 narrow:min-w-0 narrow:flex-auto narrow:overflow-hidden narrow:fold-flat",
              "flex min-h-0 min-w-0 flex-auto overflow-hidden fold-flat rounded-inherit"
            )}
          >
            {@render drawGroup(leaf, {
              deck: deck === true,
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
      narrowDeck={deck === null}
      direction={drawn.dir === "h" ? "horizontal" : "vertical"}
      onLayoutChange={(sizes) => {
        if (!ghost) {
          grid.resize(drawn.id, sizes);
        }
      }}
      bind:ref={group}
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
          data-shares={shares ? "" : undefined}
          minSize={grid.minSize}
          narrowAway={sides && !holdsFocus(kid)}
          narrowDeck={deck === null && holdsFocus(kid)}
          style={shares
            ? `--share:${shares.to[i]};--share-from:${shares.from[i]}`
            : undefined}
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
       fingers' own (deck.svelte.ts), heard while there is another group
       for them to reach: its listeners are not passive, and where they
       stand every touch waits on the page before the browser scrolls it,
       the strip of conversations too. A box of no layout of its own on the
       grid. Parked by delta: 12px is `GAP` in deck.svelte.ts;
       keep them equal. -->
  <div
    data-slot="pane-grid"
    class={boxed(
      "contents narrow:relative narrow:flex narrow:min-h-0 narrow:min-w-0 narrow:flex-auto narrow:touch-pan-x narrow:touch-pan-y narrow:overflow-hidden narrow:fold-flat",
      "relative flex min-h-0 min-w-0 flex-auto touch-pan-x touch-pan-y overflow-hidden fold-flat"
    )}
    style:--park-up="translate3d(0, calc(-100% - var(--spacing-items)), 0)"
    style:--park-here="translate3d(0, 0, 0)"
    style:--park-down="translate3d(0, calc(100% + var(--spacing-items)), 0)"
    {@attach deck === true && grid.leaves.length > 1 && stackAction}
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
        class="pointer-events-none absolute top-1/2 right-inset z-5 -translate-y-1/2 opacity-0 transition-[opacity] duration-(--duration-fast) ease-out data-lifted:opacity-100"
      >
        <div class="flex flex-col gap-items" transition:fades>
          {#each grid.leaves as one (one.id)}
            <span class="flex" transition:fades>
              <span
                data-slot="dot"
                class="size-2 rounded-pill bg-tx-2 opacity-50 transition-[height,opacity] duration-(--duration-base) ease-out data-dot-on:h-4 data-dot-on:bg-tx data-dot-on:opacity-100 motion-reduce:transition-[opacity] motion-reduce:duration-(--duration-base)"
                data-dot-on={one.id === grid.focusedLeafId || undefined}
              ></span>
            </span>
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/if}
