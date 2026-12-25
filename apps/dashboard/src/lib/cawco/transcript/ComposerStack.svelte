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
   * past it, each pile travelling with its own pane (gesture.svelte.ts
   * `stack`), the pill staying. One set of these for the composer's life: a
   * card coming or going adds or takes only itself.
   */
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { Elevated, stepVariants } from "#lib/components/ui/elevated/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import type {
    ComposerStack,
    StackShown,
    StackSurface,
  } from "./composer-stack.svelte";
  import StackCard from "./StackCard.svelte";
  import { heightOf } from "./stack-geometry";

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
    /** A surface's whole form, told whether its parts are up and the room and column it has, each a length. */
    body: Snippet<
      [surface: StackSurface, shown: StackShown, room: string, column: string]
    >;
    /** The swipe between conversations, which carries each pile with its pane; none where the composer is handed no group's panes. */
    swipe?: Attachment<HTMLElement>;
  } = $props();

  /** What stands is a question that waited, which a phone's screen folds to its bar (ComposerStack `arrivingAlone`): there, the pill draws its own ground. */
  const arriving = $derived(stack.arrivingAlone ? "arriving" : "");
</script>

<!-- The small form's row, as laid out (`--spacing-row`, which a coarse
     pointer or a phone's width makes taller). -->
<div
  data-slot="stack-strip"
  aria-hidden="true"
  class="pointer-events-none invisible absolute top-0 h-row"
  {@attach frameSize(heightOf, (value) => {
    stack.strip = value;
  })}
></div>
<!-- Kept for the composer's life, shown while a pile stands: a card coming
     or going adds and takes no node over the pill. -->
<div
  data-slot="stack-ground"
  data-up={stack.up || narrowing ? arriving : undefined}
  aria-hidden="true"
  class="pointer-events-none invisible absolute inset-0 stack-up:visible"
>
  <!-- Under a card its top runs a hair up behind the card's foot: met edge
       to edge, iOS paints the two a point apart, and the conversation
       showed in the line between (27.3 Simulator, 2026-12-26). -->
  <Elevated
    look="panel"
    class={["absolute inset-x-0 bottom-0", held ? "top-0" : "-top-0.5"]}
    joins={held ? undefined : "above"}
  >
    {#snippet children()}{/snippet}
  </Elevated>
</div>
<!-- Wider than the pill by a step each side and as tall as the column, so
     a card's ring and lift stand inside it; it clips at the pill's top
     edge, where the cards hang from, and at the column's top. Its sides
     clip nothing while a swipe carries a pile, which goes out with its pane
     and comes in with the next, never cut at the pill's edges, and only
     then: clipped on one axis alone, iOS paints what it holds a point up
     and a point to the left, and every card stood a step off the pill (27.3
     Simulator, 2026-12-26). Its listeners are on
     from the composer's mount, never added as a card comes. -->
<!-- Its height is the column, the dock's height less the shell's
     (`stack-window`), until the stack has read it: so the page's HTML draws
     it, and each card's room and column in it (`100cqb`), as they will
     stand. -->
<div
  data-slot="stack-window"
  class={[
    "pointer-events-none absolute -inset-x-6 bottom-full z-3 stack-window fold-flat",
    held ? "overflow-x-visible overflow-y-clip" : "overflow-clip",
  ]}
  style:--stack-column={stack.laid ? `${stack.column}px` : undefined}
  {@attach swipe}
  {@attach (node: HTMLElement) => {
    stack.cardsWindow = node;
    return () => {
      if (stack.cardsWindow === node) {
        stack.cardsWindow = null;
      }
    };
  }}
>
  {#each [...stack.piles.values()] as pile (pile.id)}
    <!-- A conversation not written to: built and laid out where it would
         stand, unseen and out of reach (`visibility` takes it out of the
         tab order and the accessibility tree). -->
    <!-- Its cards in a column from the window's foot up, front last: each
         a slot of the page's flow, as tall as it stands while the pile
         stands where the page's HTML drew it (`flows`, StackCard's slot), 0
         once placed, when each hangs from the foot and its `translate`
         stands it. Its room (`--pile-room`) is the layout's until the stack
         has read it. -->
    <div
      data-stack-of={pile.id}
      data-composer-away={pile !== stack.showing || undefined}
      data-offscreen={pile !== stack.showing || undefined}
      data-flow={pile.flows || undefined}
      class="absolute inset-x-6 inset-y-0 flex flex-col justify-end pile-room data-composer-away:invisible"
      style:--pile-room-desk={pile.flows
        ? pile.flowRoom(false, trayRides)
        : undefined}
      style:--pile-room-folds={pile.flows
        ? pile.flowRoom(true, trayRides)
        : undefined}
    >
      {#each [...pile.cards.values()] as entry (entry.key)}
        <StackCard
          {entry}
          {pile}
          column={stack.column}
          room={pile.frontRoom}
          {stack}
          width={stack.width}
        >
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
       its lift a layer of its own, unseen while it moves. Down, it is
       clipped away, which hit-testing honours, so nothing under it is
       restyled as it comes up (`visibility` and `pointer-events` inherit:
       flipped here, they restyled every row of the menu it held). -->
  <div
    data-slot="stack-opened"
    data-up={stack.card.up || undefined}
    class="absolute inset-x-0 top-full z-9 h-full overflow-clip fold-flat not-data-up:clipped-away"
    {@attach (node: HTMLElement) => {
      stack.card.el = node;
      return () => {
        if (stack.card.el === node) {
          stack.card.el = null;
        }
      };
    }}
  >
    <div
      aria-hidden="true"
      class="pointer-events-auto absolute inset-x-6 inset-y-0"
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
          class="pointer-events-none absolute inset-0 lift-layer opacity-100 data-moving:opacity-0 data-moving:transition-none motion-safe:transition-opacity motion-safe:duration-(--duration-fast) motion-safe:ease-out"
          data-moving={stack.card.moving || undefined}
        ></div>
      </div>
    </div>
    <div
      class={stepVariants({
        step: "up",
        class: "pointer-events-auto absolute inset-x-6 top-0 flex flex-col",
      })}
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
        (value) => {
          stack.card.height = value;
        }
      )}
    ></div>
  </div>
</div>
