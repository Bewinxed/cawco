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

<div class="flex min-w-0 items-center gap-space-2" data-slot="acts">
  {@render back?.()}
  <div class="ms-auto flex flex-none items-center gap-space-2">
    {@render on()}
  </div>
</div>
