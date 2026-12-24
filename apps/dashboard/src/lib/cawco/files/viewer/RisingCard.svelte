<script lang="ts">
  /**
   * A card risen over a page or a slide, just above the glass that opened it
   * at the view's foot (DeckView, DocumentView): a slide's notes, or the
   * words to edit. It scrolls itself and takes at most half the view, so
   * what it is about stays in sight.
   */
  import type { Snippet } from "svelte";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import { rise } from "#lib/platform/arrives.js";

  let {
    id,
    label,
    children,
  }: {
    id: string;
    /** What it holds, read out. */
    label: string;
    children: Snippet;
  } = $props();
</script>

<section
  aria-label={label}
  class={[
    floatingSurface({ motion: "none" }),
    "absolute inset-x-items bottom-side-room z-2 flex max-h-1/2 min-h-0 max-w-measure flex-col overflow-y-auto fold-room-0",
  ]}
  data-slot="rising-card"
  {id}
  in:rise={"--duration-slow"}
  out:rise={"--duration-base"}
>
  {@render children()}
</section>
