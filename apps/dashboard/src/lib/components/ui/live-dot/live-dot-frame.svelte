<script lang="ts">
  /**
   * The kit's LiveDot in a frame of its own (its states file's): one
   * status at each size it stands at (12 and 16px on the 5×5 at a status
   * dot's size, 24px at a row mark's), the 12px glyph beside a row's
   * words as rows set it, or the four statuses a session's row shows
   * (working, needs you, done, failed) beside their sessions' names, at
   * 12px and at 16px side by side.
   */
  import type { GlyphStatus } from "./glyph.js";
  import LiveDot from "./live-dot.svelte";

  let {
    status = "working",
    view = "sizes",
    words = "",
    rows = [],
  }: {
    status?: GlyphStatus;
    /** One status at each size, beside a row's words, or rows of statuses at two sizes. */
    view?: "sizes" | "row" | "rows";
    /** The row's words. */
    words?: string;
    /** The rows' statuses and words, for `rows`. */
    rows?: { status: GlyphStatus; words: string }[];
  } = $props();

  /** The two sizes a row's mark stands at, side by side in `rows`. */
  const ROW_SIZES = [
    { size: "dot", label: "12px" },
    { size: "md", label: "16px" },
  ] as const;
</script>

{#if view === "sizes"}
  <div class="flex items-end gap-space-6">
    <LiveDot {status} />
    <LiveDot size="md" {status} />
    <LiveDot size="lg" {status} />
  </div>
{:else if view === "rows"}
  <div class="flex flex-wrap gap-x-space-8 gap-y-space-4">
    {#each ROW_SIZES as one (one.size)}
      <div class="flex w-60 max-w-full flex-col gap-space-2">
        <p class="text-tx-2 type-meta">{one.label}</p>
        {#each rows as row (row.status)}
          <div
            class="mark-line flex min-w-0 items-center gap-space-2 type-label"
          >
            <LiveDot size={one.size} status={row.status} />
            <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
              >{row.words}</span
            >
          </div>
        {/each}
      </div>
    {/each}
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
