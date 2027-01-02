<script lang="ts">
  /**
   * What stands on the composer, grown out of its pill (composer-stack.svelte.ts),
   * in the composer's dock from the pill's top edge up its column: each
   * conversation's pile, built, the one written to seen, and in front of
   * them the stack's own card for a `/` or `@` menu or find's places. Each
   * is cut at the pill's top by a window of its own, a size container the
   * pill's width and a little over each side (design.css `stack-window`),
   * which never moves. The pill's own ground, drawn while one stands, is in
   * the pill's shell (Composer). One set of these for the composer's life: a
   * card coming or going adds or takes only itself.
   *
   * On the phone's strip of conversations (`strip`) each pile lies at its
   * own conversation's screen, as its pane does (design.css `pile-slot`),
   * so the browser carries it with its pane in every frame of a swipe,
   * whatever the page is doing; the stack's own card stands still with the
   * pill (`strip-still`).
   */
  import type { Snippet } from "svelte";
  import { stepVariants } from "#lib/components/ui/elevated/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import {
    type ComposerStack,
    outlineFrom,
    PILL_LANE,
    type StackStrip,
    type StackSurface,
  } from "./composer-stack.svelte";
  import StackCard from "./StackCard.svelte";

  let {
    stack,
    trayRides,
    mark: markOf,
    body: bodyOf,
    strip,
  }: {
    stack: ComposerStack;
    /** The tray row rides on the pile's top, inside the column with the cards (ComposerStack `room`). */
    trayRides: boolean;
    /** A surface's mark on its small form. */
    mark: Snippet<[surface: StackSurface]>;
    /** A surface's whole form, told whether its controls are the person's and the room and column it has, each a length. */
    body: Snippet<
      [surface: StackSurface, shown: boolean, room: string, column: string]
    >;
    /** The phone's strip each pile lies on with its pane; none off it. */
    strip?: StackStrip;
  } = $props();
</script>

<!-- The piles, from the dock's top down to the pill's (Composer's dock,
     `dock-tracks`), across the strip's whole track on the phone. -->
<div
  data-slot="stack-piles"
  class="pointer-events-none relative z-3 col-start-1 row-start-1 row-end-4"
>
  {#each [...stack.piles.values()] as pile (pile.id)}
    <!-- Its conversation's screen (`pile-slot`), the pill's place in it
         (`PILL_LANE`), a surface a step in as the pill's column is
         (`steps-in`), and its window (`stack-window`): as tall as the
         column and wider than the pill, it clips at the pill's top edge,
         where the cards hang from, at the column's top, and past where
         anything it holds is seen at its sides. It clips both axes for
         WebKit bug 330142 (DockBox says how and until when): open at its
         sides, every card stood a point aside of it. A switch's settle moves
         the screen (gesture.svelte.ts `arrive`). -->
    <div
      data-pile-slot={pile.id}
      class="pile-slot grid grid-cols-1 justify-items-center"
      style:--pager-left={strip?.left(pile.id)}
      style:--pager-width={strip?.width}
    >
      <div class="relative steps-in {PILL_LANE}">
        <div
          data-slot="stack-window"
          class="absolute inset-y-0 stack-window overflow-clip fold-flat"
        >
          <!-- A conversation not written to: built and laid out where it would
               stand, unseen and out of reach (`pile-drawn`); beside the one in
               front on the strip, drawn and inert. -->
          <!-- Its cards in a column from the window's foot up, front last: each
               a slot of the page's flow, as tall as its form (StackCard's slot),
               in the room the layout works out (`--pile-room`). It rises out of
               the pill and folds into it by its own `translate` (`stack-pile`),
               and it tells its height as the layout reports it (`StackPile.height`)
               for what rides on its top outside the composer's box. -->
          <div
            data-stack-of={pile.id}
            data-composer-away={pile !== stack.showing || undefined}
            data-offscreen={pile !== stack.showing || undefined}
            data-down={!pile.raised || undefined}
            data-near={strip?.near(pile.id) || undefined}
            inert={pile !== stack.showing && strip?.near(pile.id)}
            class="absolute stack-pill bottom-0 flex flex-col justify-end stack-pile pile-room pile-drawn"
            style:--pile-room-desk={pile.roomLength(false, trayRides)}
            style:--pile-room-folds={pile.arrives
              ? pile.roomLength(true, trayRides)
              : undefined}
            ontransitionend={(event) => {
              if (event.target === event.currentTarget) {
                pile.landed();
              }
            }}
            ontransitioncancel={(event) => {
              if (event.target === event.currentTarget) {
                pile.landed();
              }
            }}
            {@attach stack.pileSize(pile)}
            {@attach () => {
              // With no motion there is no transition to end: it lands at once.
              if (!(pile.raised || motionOk.current)) {
                pile.landed();
              }
            }}
          >
            <!-- The outline round the card in front, its ground: from that
                 card's top (where its slot tells it, `frontSize`) down past the
                 pill's, where the window cuts it. As the front changes it goes
                 from one card's top to the next one's (`stack-outline`), once the
                 pile has stood drawn (`glides`); a hand pulls it down without the
                 card's body (ComposerStack `drawer`). It stands only while a
                 card does, queued or folding: kept, it held the height its last
                 card told it, and with that card gone and the pile laid out at
                 nothing it stood round an empty room over the transcript. -->
            {#if pile.queued}
              <div
                aria-hidden="true"
                data-glides={(pile.glides && !stack.still) || undefined}
                class="stack-outline"
                style:--outline-z={pile.outlineZ}
                {@attach (node: HTMLElement) => {
                  pile.outline = node;
                  return () => {
                    if (pile.outline === node) {
                      pile.outline = null;
                    }
                  };
                }}
              >
                <div
                  data-slot="outline-ring"
                  class="absolute inset-0 rounded-lg surface-flow-ring"
                >
                  <div
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-0 -z-1 lift-layer"
                  ></div>
                </div>
              </div>
            {/if}
            {#each [...pile.cards.values()] as entry (entry.key)}
              <StackCard {entry} {pile} {stack}>
                {#snippet mark()}
                  {@render markOf(entry.surface)}
                {/snippet}
                {#snippet children(shown, room, column)}
                  {@render bodyOf(entry.surface, shown, room, column)}
                {/snippet}
              </StackCard>
            {/each}
          </div>
        </div>
      </div>
    </div>
  {/each}
</div>
<!-- The stack's own card, in front of the piles: a screen that stands
     still with the pill on the strip (`strip-still`), and the pill's place
     in it, as a pile's. -->
<div
  class="pointer-events-none z-3 col-start-1 row-start-1 row-end-4 grid grid-cols-1 justify-items-center strip-still"
  style:--pager-width={strip?.width}
>
  <div class="relative steps-in {PILL_LANE}">
    <div
      data-slot="stack-window"
      class="absolute inset-y-0 stack-window overflow-clip fold-flat"
    >
      <!-- What the person opened that stands straight on the pill (a `/` or
           `@` menu, find's places): the stack's own card, kept for the
           composer's life and in front of every pile, which wait in the pill
           while it stands. The box of what stands in it is stood in its host
           (ComposerStack `straight`); it is the same raised card as a pile's,
           rising and folding by its own `translate` (design.css
           `stack-straight`), its outline told its height by its host. Down,
           it is clipped away, which hit-testing honours, so nothing under it
           is restyled as it comes up (`visibility` and `pointer-events`
           inherit: flipped here, they restyled every row of the menu it
           held). -->
      <div
        data-slot="stack-opened"
        data-up={stack.card.up || undefined}
        data-down={!stack.card.raised || undefined}
        class="absolute stack-pill bottom-0 stack-pile stack-straight not-data-up:clipped-away"
        ontransitionend={(event) => {
          if (event.target === event.currentTarget) {
            stack.card.landed();
          }
        }}
        ontransitioncancel={(event) => {
          if (event.target === event.currentTarget) {
            stack.card.landed();
          }
        }}
      >
        <div
          aria-hidden="true"
          data-glides={stack.card.glides || undefined}
          class="stack-outline"
          {@attach (node: HTMLElement) => {
            stack.card.ground = node;
            return () => {
              if (stack.card.ground === node) {
                stack.card.ground = null;
              }
            };
          }}
        >
          <div
            data-slot="outline-ring"
            class="pointer-events-auto absolute inset-0 rounded-lg surface-flow-ring"
          >
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 -z-1 lift-layer"
            ></div>
          </div>
        </div>
        <!-- What stands in it, cut at the card's top while the card comes up over
               it: a clip of its own, so the outline's ring, drawn round the card,
               is whole. -->
        <div class="relative overflow-clip fold-flat">
          <div
            data-slot="straight-host"
            class={stepVariants({
              step: "up",
              class: "pointer-events-auto relative flex flex-col",
            })}
            data-coming-in={stack.card.coming || undefined}
            {@attach outlineFrom(() => stack.card.ground)}
            {@attach (node: HTMLElement) => {
              stack.card.host = node;
              return () => {
                if (stack.card.host === node) {
                  stack.card.host = null;
                }
              };
            }}
            {@attach frameSize(
              (node: HTMLElement) => node.offsetHeight,
              (height) => {
                stack.card.height = height;
              }
            )}
          ></div>
        </div>
      </div>
    </div>
  </div>
</div>
