<script lang="ts">
  /**
   * The kit's LiveDot in a frame of its own (its states file's): one
   * status at each size it stands at (12 and 16px on the 5×5 at a status
   * dot's size, 24px at a row mark's), the 12px glyph beside a row's words as rows set it, or the ring
   * round an 18px mark beside a name and a 32px face.
   */
  import { IconAgent } from "#lib/icons.js";
  import DotTracer from "./dot-tracer.svelte";
  import type { GlyphStatus } from "./glyph.js";
  import LiveDot from "./live-dot.svelte";

  let {
    status = "working",
    view = "sizes",
    words = "",
  }: {
    status?: GlyphStatus;
    /** One status at each size, beside a row's words, or the rings. */
    view?: "sizes" | "row" | "tracers";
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
{:else if view === "row"}
  <div
    class="mark-line flex w-72 max-w-full items-center gap-space-2 type-label"
  >
    <LiveDot {status} />
    <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
      >{words}</span
    >
  </div>
{:else}
  <div class="flex items-center gap-space-8 p-space-2">
    <div class="flex items-center gap-space-3 type-label">
      <span
        class="relative flex size-4.5 flex-none items-center justify-center rounded-xs bg-accent text-on-accent"
      >
        <IconAgent class="size-icon-sm" />
        <DotTracer size={18} />
      </span>
      <span>Claude</span>
    </div>
    <span
      class="relative flex size-8 flex-none items-center justify-center rounded-sm bg-accent text-on-accent"
    >
      <IconAgent class="size-icon-md" />
      <DotTracer size={32} tone="needs" />
    </span>
  </div>
{/if}
