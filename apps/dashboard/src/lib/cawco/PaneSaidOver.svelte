<!--
  What a conversation says of its connection (pane-said.svelte.ts), in the
  place of a line that is already drawn: a tab's title, an ask's title, a
  field's hint. The line (`children`) keeps its box: it alone sizes the one
  box they share, and it stays laid out, unseen, while the state stands.
  The state is laid over that box (`absolute inset-0`) and takes no room of
  its own, so a longer sentence is cut at the line's end and never widens
  or heightens the line: nothing beside it, under it or after it moves. The two cross
  in place on opacity alone (DESIGN.md, The Steady Swap Rule), and a state
  that follows another morphs its words where they stand (MorphText). The
  glyph (LiveDot) says the state at a glance; the words say it to a screen
  reader as well as to the eye.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import type { PaneSaid } from "./pane-said.svelte";

  let {
    said,
    children,
  }: {
    /** What the conversation says now; null: the line is the line. */
    said: PaneSaid | null;
    /** The line that stands here when all is well. */
    children: Snippet;
  } = $props();

  /** The last state shown, held while it crosses back to the line. */
  let held = $state<PaneSaid | null>(null);
  $effect.pre(() => {
    if (said) {
      held = said;
    }
  });
  const shown = $derived(said ?? held);
</script>

<span
  class="relative grid min-w-0 grid-cols-1 items-center"
  data-said={said ? "" : undefined}
  data-slot="pane-said-over"
>
  <span
    class="col-start-1 row-start-1 grid min-w-0 transition-opacity duration-(--duration-base) ease-out in-data-said:opacity-0"
    aria-hidden={said ? "true" : undefined}
  >
    {@render children()}
  </span>
  <span
    class="absolute inset-0 flex items-center gap-space-2 overflow-hidden opacity-0 transition-opacity duration-(--duration-base) ease-out in-data-said:opacity-100"
    aria-hidden={said ? undefined : "true"}
    data-slot="pane-said"
    role="status"
  >
    {#if shown}
      <LiveDot status={shown.status} />
      <span class="min-w-0 truncate"><MorphText text={shown.words} /></span>
    {/if}
  </span>
</span>
