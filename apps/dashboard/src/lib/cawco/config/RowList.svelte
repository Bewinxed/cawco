<script lang="ts">
  /**
   * The list a section's rows sit in: 2px apart, no hairlines, each
   * filling under the pointer (design.css `row-fill`). `divided`: a
   * list in a card (a project's settings), its rows meeting at a hairline
   * between each that runs from the rows' content edge to their content
   * edge (the card's own), not across the fill's bleed. Rows arriving,
   * leaving or moving, and the lines under them, reflow on the house timing
   * (motion/rows.svelte.ts).
   */
  import type { Snippet } from "svelte";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";

  let {
    label,
    divided = false,
    children,
  }: { label: string; divided?: boolean; children: Snippet } = $props();
</script>

<!-- The list is a `ul` owning the subgrid columns once
     (`rows-grid`: inset | lead | gutter | body | controls | inset), the lead
     grid's keylines (design.css `lead-grid`) inside the fill's bleed, so
     every SectionRow's lead, text, controls, and `below` note align by
     construction. -->
<div class="isolate -mx-items">
  <ul
    aria-label={label}
    class={[
      "@container/rows my-0 rows-grid list-none gap-x-0 p-0",
      divided
        ? "[&>li]:relative [&>li:not(:first-child)]:before:absolute [&>li:not(:first-child)]:before:inset-x-items [&>li:not(:first-child)]:before:top-0 [&>li:not(:first-child)]:before:border-t [&>li:not(:first-child)]:before:border-ui"
        : "gap-y-inside",
    ]}
    style:--row-cols={"var(--spacing-items) var(--spacing-lead) var(--spacing-items) minmax(0, 1fr) auto var(--spacing-items)"}
    {@attach reflow()}
  >
    {@render children()}
  </ul>
</div>
