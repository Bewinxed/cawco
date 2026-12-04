<script lang="ts">
  /**
   * A status's glyph in its one cell (the stop tray's rows): the kit's live
   * mark for the status, in its own ink and breath, or the spinner while it
   * is on its way (`status` null), the glyphs of a change giving way to one
   * another on the house's glyph swap. What it means is said in words beside
   * it, on screen or to a screen reader.
   */
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";

  let {
    status,
  }: {
    /** The status its live mark shows; null while it is on its way. */
    status: GlyphStatus | null;
  } = $props();
</script>

<span data-slot="glyph" class="inline-grid flex-none" data-box>
  <GlyphSwap shows={status ?? "spinner"}>
    {#snippet glyph(shown: GlyphStatus | "spinner")}
      {#if shown === "spinner"}
        <Spinner aria-hidden="true" class="flex-none" role="presentation" />
      {:else}
        <LiveDot size="md" status={shown} />
      {/if}
    {/snippet}
  </GlyphSwap>
</span>
