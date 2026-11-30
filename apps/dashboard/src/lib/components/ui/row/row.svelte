<script lang="ts">
  /**
   * Canonical subgrid row (`ui/row`), on the lead grid (design.css
   * `lead-grid`): it spans every column of its enclosing `RowList`
   * (`row-cells`), so its lead mark centres in the lead column, its body
   * starts on the text keyline and its trail ends on the list's content
   * edge, the same in every row. Its lead, its body's first line and its
   * trail stand on one axis, the first line (`lead-axis`), however many
   * lines the body runs to. Its body is trimmed to its ink (`lead-words`):
   * the lines in it stack as blocks. Its block room is what the row's least
   * height leaves round the lead (`--spacing-row` less `--spacing-lead`,
   * halved), above the lead and below the last baseline alike, so a
   * one-line row is that height with everything centred on its line.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let {
    as = "li",
    lead,
    trail,
    below,
    class: className,
    children,
    ...rest
  }: HTMLAttributes<HTMLElement> & {
    /** Semantic element for the row (`li` in lists, `div` in menus/listboxes). */
    as?: "li" | "div";
    /** Optional leading mark cell (column 1). */
    lead?: Snippet;
    /** Optional trailing controls/status cell (column 3). */
    trail?: Snippet;
    /** Optional secondary content aligned directly under the body track. */
    below?: Snippet;
    children: Snippet;
  } = $props();
</script>

<svelte:element
  this={as}
  data-slot="row-item"
  class={cn(
    "row-cells lead-axis min-h-row gap-y-space-1 lead-room-row",
    className
  )}
  {...rest}
>
  {#if lead}
    <span data-slot="row-lead" class="col-start-1 lead-mark">
      {@render lead()}
    </span>
  {/if}
  <span data-slot="row-body" class="col-start-2 lead-words min-w-0">
    {@render children()}
  </span>
  {#if trail}
    <span data-slot="row-trail" class="col-start-3 lead-mark justify-self-end">
      <span class="flex items-center gap-space-2">{@render trail()}</span>
    </span>
  {/if}
  {#if below}
    <div
      data-slot="row-below"
      class="col-start-2 col-span-2 lead-last min-w-0 @max-xs/rows:col-start-1 @max-xs/rows:col-span-3"
    >
      {@render below()}
    </div>
  {/if}
</svelte:element>
