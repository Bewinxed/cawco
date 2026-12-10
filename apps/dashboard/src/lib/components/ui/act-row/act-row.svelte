<script lang="ts">
  /**
   * The acts that settle an ask, one row on every card that asks: the act
   * that turns the work back (Deny, Send back) on the row's start edge, the
   * act that lets it go on (Approve, Send) on its end edge, so the act that
   * moves work forward stands in one place on every card and the two never
   * touch (DESIGN.md, Permissions: "Approve and Deny are peers … at
   * opposite ends of their row"). Words-and-trail columns (design.css
   * `grid-cols-fluid-auto`): the back act at the start, the on act in the
   * trailing column whether or not a back act stands, several on acts a
   * step apart there.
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

<div
  class="grid min-w-0 grid-cols-fluid-auto items-center gap-x-space-2"
  data-slot="acts"
>
  {#if back}
    <div class="justify-self-start">{@render back()}</div>
  {/if}
  <div class="col-start-2 flex items-center gap-space-2">{@render on()}</div>
</div>
