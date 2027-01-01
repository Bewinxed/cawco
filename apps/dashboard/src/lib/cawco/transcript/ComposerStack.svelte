<script lang="ts">
  /**
   * What stands on the composer, grown out of its pill (composer-stack.svelte.ts):
   * a still window from the pill's top edge up the pane's column, clipped by
   * its own box and never moving, and in it each conversation's pile, built,
   * the one written to seen, and in front of them the stack's own card for
   * a `/` or `@` menu or find's places. While a pile or that card stands
   * the pill's own ground is
   * drawn here, open at its top, so the pill and the card on it read as one
   * shape (the Deck, tsk-721); whole while a swipe carries the conversations
   * past it, each pile travelling with its own pane on the strip's scroll
   * (design.css `pile-pager`, gesture.svelte.ts `stack`), the pill staying. One set of these for the composer's life: a
   * card coming or going adds or takes only itself.
   */
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { Elevated, stepVariants } from "#lib/components/ui/elevated/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import type { ComposerStack, StackSurface } from "./composer-stack.svelte";
  import StackCard from "./StackCard.svelte";

  let {
    stack,
    held,
    trayRides,
    narrowing = false,
    mark: markOf,
    body: bodyOf,
    swipe,
  }: {
    stack: ComposerStack;
    /** A swipe is carrying the conversations: the pill stands whole. */
    held: boolean;
    /** The tray row rides on the pile's top, inside the column with the cards (ComposerStack `room`). */
    trayRides: boolean;
    /** The composer narrows back from a card's width (Composer `turn`): its ground draws the pill until it has. */
    narrowing?: boolean;
    /** A surface's mark on its small form. */
    mark: Snippet<[surface: StackSurface]>;
    /** A surface's whole form, told whether its controls are the person's and the room and column it has, each a length. */
    body: Snippet<
      [surface: StackSurface, shown: boolean, room: string, column: string]
    >;
    /** The swipe between conversations, which carries each pile with its pane; none where the composer is handed no group's panes. */
    swipe?: Attachment<HTMLElement>;
  } = $props();

  /** This composer's own, in the anchors its outlines hang from: another composer on the page may write to the same conversation. */
  const uid = $props.id();
  /** The anchor the straight card's host is named as, its outline's. */
  const straightAnchor = `--stack-straight-${uid}`;
  /** The anchor pile `id`'s card standing whole is named as, its outline's. */
  const anchorOf = (pile: { anchor: string }) => `${pile.anchor}-${uid}`;

  /** What stands is a question that waited, which a phone's screen folds to its bar (ComposerStack `arrivingAlone`): there, the pill draws its own ground. */
  const arriving = $derived(stack.arrivingAlone ? "arriving" : "");
</script>

<!-- Kept for the composer's life, shown while a pile stands: a card coming
     or going adds and takes no node over the pill. -->
<div
  data-slot="stack-ground"
  data-up={stack.up || narrowing ? arriving : undefined}
  aria-hidden="true"
  class="pointer-events-none invisible absolute inset-0 stack-up:visible"
>
  <Elevated
    look="panel"
    class="absolute inset-0"
    joins={held ? undefined : "above"}
  >
    {#snippet children()}{/snippet}
  </Elevated>
</div>
<!-- As tall as the column, and wider than the pill (design.css
     `stack-window`): it clips at the pill's top edge, where the cards hang
     from, at the column's top, and past where anything it holds is seen at
     its sides. It clips both axes for WebKit bug 330142 (DockBox says how
     and until when): open at its sides, every card stood a point aside of it.
     Its listeners are on from the composer's mount, never added as a card
     comes. -->
<div
  data-slot="stack-window"
  data-carries={swipe ? "" : undefined}
  class="pointer-events-none absolute bottom-full z-3 stack-window overflow-clip fold-flat"
  {@attach swipe}
>
  {#each [...stack.piles.values()] as pile (pile.id)}
    <!-- A conversation not written to: built and laid out where it would
         stand, unseen and out of reach (`visibility` takes it out of the
         tab order and the accessibility tree). -->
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
      class="absolute stack-pill bottom-0 flex flex-col justify-end stack-pile pile-room pile-pager data-composer-away:invisible"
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
           card's top (its anchor, `pile.anchor`) down past the pill's,
           where the window cuts it. As the front changes it goes from one
           card's top to the next one's (`stack-outline`), once the pile has
           stood drawn (`glides`); a hand pulls it down without the card's
           body (ComposerStack `drawer`). -->
      <div
        aria-hidden="true"
        data-glides={(pile.glides && !stack.still) || undefined}
        class="stack-outline"
        style:--outline-anchor={anchorOf(pile)}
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
        <div class="absolute inset-0 rounded-lg surface-flow-ring">
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 -z-1 lift-layer"
          ></div>
        </div>
      </div>
      {#each [...pile.cards.values()] as entry (entry.key)}
        <StackCard anchor={anchorOf(pile)} {entry} {pile} {stack}>
          {#snippet mark()}
            {@render markOf(entry.surface)}
          {/snippet}
          {#snippet children(shown, room, column)}
            {@render bodyOf(entry.surface, shown, room, column)}
          {/snippet}
        </StackCard>
      {/each}
    </div>
  {/each}
  <!-- What the person opened that stands straight on the pill (a `/` or
       `@` menu, find's places): the stack's own card, kept for the
       composer's life and in front of every pile, which wait in the pill
       while it stands. The box of what stands in it is stood in its host
       (ComposerStack `straight`); it is the same raised card as a pile's,
       rising and folding by its own `translate` (design.css
       `stack-straight`), its outline hung from its host. Down, it is
       clipped away, which hit-testing honours, so nothing under it is
       restyled as it comes up (`visibility` and `pointer-events` inherit:
       flipped here, they restyled every row of the menu it held). -->
  <div
    data-slot="stack-opened"
    data-up={stack.card.up || undefined}
    data-down={!stack.card.raised || undefined}
    class="absolute stack-pill bottom-0 z-9 stack-pile stack-straight not-data-up:clipped-away"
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
      class="pointer-events-auto stack-outline"
      style:--outline-anchor={straightAnchor}
      {@attach (node: HTMLElement) => {
        stack.card.ground = node;
        return () => {
          if (stack.card.ground === node) {
            stack.card.ground = null;
          }
        };
      }}
    >
      <div class="absolute inset-0 rounded-lg surface-flow-ring">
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
          class: "pointer-events-auto relative flex flex-col straight-host",
        })}
        data-coming-in={stack.card.coming || undefined}
        style:--stack-anchor={straightAnchor}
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
