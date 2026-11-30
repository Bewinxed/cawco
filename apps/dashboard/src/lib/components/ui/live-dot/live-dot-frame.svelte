<script lang="ts">
  /**
   * The kit's LiveDot in a frame of its own (its states file's): one
   * status at each size it stands at (12 and 16px on the 5×5 at a status
   * dot's size, 24px at a row mark's), or the 12px glyph beside a row's
   * words as rows set it.
   */
  import type { GlyphStatus } from "./glyph.js";
  import LiveDot from "./live-dot.svelte";

  let {
    status = "working",
    view = "sizes",
    words = "",
  }: {
    status?: GlyphStatus;
    /** One status at each size, or beside a row's words. */
    view?: "sizes" | "row";
    /** The row's words. */
    words?: string;
  } = $props();
</script>

{#if view === "sizes"}
  <div class="flex items-end gap-space-6">
    <LiveDot {status} />
    <LiveDot size="md" {status} />
    <LiveDot size="lg" {status} />
  </div>
{:else}
  <div
    class="mark-line flex w-72 max-w-full items-center gap-space-2 type-label"
  >
    <LiveDot {status} />
    <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
      >{words}</span
    >
  </div>
{/if}
