<script lang="ts">
  /**
   * The acts that settle a card on Home, one row in every kind: the act
   * that turns the work back (Deny, Send back) on the card's start edge,
   * the act that lets it go on (Approve, Send, Try again) on its end
   * edge, so the act that moves work forward stands in one place on every
   * card (DESIGN.md, Permissions: "Approve and Deny are peers … at opposite
   * ends of their row").
   */
  import type { Snippet } from "svelte";

  let {
    back,
    on,
  }: {
    /** The act that turns it back; none where it has none. */
    back?: Snippet;
    /** The act that lets it go on. */
    on: Snippet;
  } = $props();
</script>

<!-- Words-and-trail columns (design.css `grid-cols-fluid-auto`): the act
     that turns it back at the start, the one that lets it go on in the
     trailing column, whether or not a back act stands. -->
<div
  class="grid min-w-0 grid-cols-fluid-auto items-center gap-x-space-2"
  data-slot="acts"
>
  {#if back}
    <div class="justify-self-start">{@render back()}</div>
  {/if}
  <div class="col-start-2 flex items-center gap-space-2">{@render on()}</div>
</div>
