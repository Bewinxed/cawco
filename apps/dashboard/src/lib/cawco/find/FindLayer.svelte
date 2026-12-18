<script lang="ts">
  /**
   * Find's places, grown out of the composer at every width: straight on
   * the pill in its stack's card (Composer `findStand`, ComposerStack
   * `straight`), in front of every pile, which wait in the pill while they
   * stand, the card and the pill one shape. It is opened and folded from
   * the find field's place. It
   * stands over the transcript's foot without moving it (the composer's
   * brief, The Composer Layer Rule); the transcript's foot grows by the
   * card's height (Composer `onfoot`, ComposerStack `cardRise`), so the
   * words stepped to land above it, at the conversation's end too. A menu or
   * the canvas opening puts it away; an ask arriving leaves it. One thing
   * the person opens stands over the pill at a time: its standing puts away
   * the plan or the list of what waits (composer-stack.svelte.ts `ducked`),
   * and either opening puts it away (composer-stack.svelte.ts).
   */
  import { findInWords } from "@cawco/core/words/find-in";
  import type { ComposerStack } from "../transcript/composer-stack.svelte";
  import type { ConversationFind } from "./conversation-find.svelte";
  import FindPlaces from "./FindPlaces.svelte";

  let {
    find,
    stack,
  }: {
    find: ConversationFind;
    /** The composer's stack, whose card it stands in: the room it has. */
    stack: ComposerStack;
  } = $props();

  /**
   * How tall it may stand: at most the room the stack has over the pill, and
   * no more than a little over half the column, so the place stepped to
   * stays readable above it. Our own call, from the shaping frames.
   */
  const room = $derived(
    Math.min(stack.room, Math.max(200, stack.column * 0.55))
  );
</script>

<section
  data-slot="find-layer"
  aria-label={findInWords.places}
  class="flex max-h-find-room flex-col overflow-clip fold-flat"
  style:--find-room="{room}px"
>
  <FindPlaces {find} />
</section>
