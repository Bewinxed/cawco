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
  import type { ComposerStack, StackSurface } from "./composer-stack.svelte";
  import StackCard from "./StackCard.svelte";

  let {
    stack,
    held,
    narrowing = false,
    mark: markOf,
    body: bodyOf,
    swipe,
  }: {
    stack: ComposerStack;
    /** A swipe is carrying the conversations: the pill stands whole. */
    held: boolean;
    /** The composer narrows back from a card's width (Composer `turn`): its ground draws the pill until it has. */
    narrowing?: boolean;
    /** A surface's mark on its small form. */
    mark: Snippet<[surface: StackSurface]>;
    /** A surface's whole form, told whether its parts are up and the room it has. */
    body: Snippet<
      [surface: StackSurface, shown: boolean, room: number, column: number]
    >;
    /** The swipe between conversations, which carries each pile with its pane; none where the composer is handed no group's panes. */
    swipe?: Attachment<HTMLElement>;
  } = $props();
</script>

<!-- The small form's row, as laid out (`--spacing-row`, which a coarse
     pointer or a phone's width makes taller). -->
<div
  aria-hidden="true"
  class="pointer-events-none invisible absolute top-0 h-row"
  {@attach frameSize(
    (node: HTMLElement) => node.offsetHeight,
    (value) => {
      stack.strip = value;
    }
  )}
></div>
<!-- Kept for the composer's life, shown while a pile stands: a card coming
     or going adds and takes no node over the pill. -->
<div
  data-slot="stack-ground"
  data-up={stack.up || narrowing || undefined}
  aria-hidden="true"
  class="pointer-events-none invisible absolute inset-0 data-up:visible"
>
  <Elevated
    look="panel"
    class="absolute inset-0"
    joins={held ? undefined : "above"}
  >
    {#snippet children()}{/snippet}
  </Elevated>
</div>
<!-- Wider than the pill by a step each side and as tall as the column, so
     a card's ring and lift stand inside it; it clips at the pill's top
     edge, where the cards hang from, and at the column's top. Its sides
     clip nothing: a pile a swipe carries goes out with its pane and comes
     in with the next, never cut at the pill's edges. Its listeners are on
     from the composer's mount, never added as a card comes. -->
<div
  data-slot="stack-window"
  class="pointer-events-none absolute -inset-x-6 bottom-full z-3 h-stack-column overflow-x-visible overflow-y-clip fold-flat"
  style:--stack-column="{stack.column}px"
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
    <div
      data-stack-of={pile.id}
      data-composer-away={pile !== stack.showing || undefined}
      data-offscreen={pile !== stack.showing || undefined}
      class="absolute inset-x-6 inset-y-0 data-composer-away:invisible"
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
    class="pointer-events-auto absolute inset-x-6 top-full z-9 h-full overflow-x-visible overflow-y-clip fold-flat not-data-up:clipped-away"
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
      class="absolute inset-0"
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
        class: "absolute inset-x-0 top-0 flex flex-col",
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
