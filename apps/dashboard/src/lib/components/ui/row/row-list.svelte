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
   * state badges stand one width down the list, whatever their words (the
   * owner's ask on the live state: "where the badges widths we try to make
   * them align"). A badge's glyph and word stand centred in it
   * (`centred`), or its glyph on its start edge, every glyph of the list in
   * one column, and its word centred in the rest (`split`).
   *
   * `trailStart`: every row's trail stands on the trail column's start
   * edge, the column as wide as its widest trail and its end on the list's
   * content edge. A column of state badges then shares one start, every
   * glyph in one column and every word from one x, and each badge keeps its
   * own width, so none holds room it does not fill (as a payments table's
   * status column stands, Stripe's; and a deployments list's, Vercel's).
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let {
    as = "ul",
    cols,
    evenTrail,
    trailStart,
    class: className,
    children,
    ...rest
  }: HTMLAttributes<HTMLElement> & {
    /** Semantic container element. */
    as?: "ul" | "ol" | "div";
    /** Override `--row-cols` track template when a list needs custom columns. */
    cols?: string;
    /** Every row's trail one width, the column's widest, a badge in it filling it. */
    evenTrail?: "centred" | "split";
    /** Every row's trail on the trail column's start edge, each at its own width. */
    trailStart?: boolean;
    children: Snippet;
  } = $props();
</script>

<svelte:element
  this={as}
  data-slot="row-list"
  class={cn(
    "@container/rows rows-grid gap-x-space-3 gap-y-space-1 m-0 p-0 list-none",
    evenTrail &&
      "[&_[data-slot=row-trail]]:justify-self-stretch [&_[data-slot=row-trail]>span]:justify-self-stretch [&_[data-slot=row-trail]_[data-slot=badge]]:w-full",
    evenTrail === "centred" &&
      "[&_[data-slot=row-trail]_[data-slot=badge]]:justify-center",
    trailStart && "[&_[data-slot=row-trail]]:justify-self-start",
    evenTrail === "split" &&
      "[&_[data-slot=row-trail]_[data-slot=badge]]:justify-start [&_[data-slot=row-trail]_[data-slot=badge]>span]:mx-auto",
    className
  )}
  style:--row-cols={cols ?? "var(--spacing-lead) minmax(0, 1fr) auto"}
  {...rest}
>
  {@render children()}
</svelte:element>
