<script lang="ts">
  /**
   * Canonical list container for aligned rows (`ui/row`): declares the shared
   * column tracks once (`rows-grid`) and scopes a `@container/rows` query so
   * every `Row` inside inherits the exact same lead, body, and trailing rails
   * via `grid-template-columns: subgrid` (`row-cells`): the lead grid's
   * (design.css `lead-grid`) lead column, gutter, words and trail, its
   * content edge the list's own.
   *
   * `evenTrail`: every row's trailing cell takes the trail column's whole
   * width, the widest row's, and a badge in it fills that width, so the
   * rows' state badges stand one width down the list, whatever their words
   * (the owner's thought on the live state: "where the badges widths we try
   * to make them align").
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let {
    as = "ul",
    cols,
    evenTrail = false,
    class: className,
    children,
    ...rest
  }: HTMLAttributes<HTMLElement> & {
    /** Semantic container element. */
    as?: "ul" | "ol" | "div";
    /** Override `--row-cols` track template when a list needs custom columns. */
    cols?: string;
    /** Every row's trail one width, the column's widest, a badge in it filling it. */
    evenTrail?: boolean;
    children: Snippet;
  } = $props();
</script>

<svelte:element
  this={as}
  data-slot="row-list"
  class={cn(
    "@container/rows rows-grid gap-x-space-3 gap-y-space-1 m-0 p-0 list-none",
    evenTrail &&
      "[&_[data-slot=row-trail]]:justify-self-stretch [&_[data-slot=row-trail]>span]:justify-self-stretch [&_[data-slot=row-trail]_[data-slot=badge]]:w-full [&_[data-slot=row-trail]_[data-slot=badge]]:justify-start",
    className
  )}
  style:--row-cols={cols ?? "var(--spacing-lead) minmax(0, 1fr) auto"}
  {...rest}
>
  {@render children()}
</svelte:element>
