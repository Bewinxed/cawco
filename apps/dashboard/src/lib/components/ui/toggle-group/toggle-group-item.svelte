<script lang="ts">
  import { ToggleGroup as ToggleGroupPrimitive } from "bits-ui";
  import { segmentedVariants } from "#lib/components/ui/segmented/index.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    value = $bindable(),
    compact = false,
    fit = false,
    class: className,
    children,
    ...restProps
  }: ToggleGroupPrimitive.ItemProps & {
    /**
     * A segment carrying a mark and a count beside its words
     * (segmentedVariants `compact`, which now adds nothing: its room is the
     * mark box's, as every segment's is).
     */
    compact?: boolean;
    /**
     * The segment gives up its side room before its row scrolls: its side
     * room each side, the mark box's `--mark-px` that every segment and tab
     * stands its words in from its edges, is a grid track that grows to it
     * and counts nothing toward the segment's least width, its words between
     * at their own width (each track holds an empty cell, so the words, bare
     * text the mark line leaves as it was, fall in the middle one). A group
     * a little wider than its row fits whole; only a row narrower than the
     * words alone leaves the group to its caller's scroller. Its baseline
     * is its words', where a grid's own is its first cell's, an empty one
     * here, so a row lines it up with the words beside it. Words only.
     */
    fit?: boolean;
  } = $props();

  type Said = Parameters<
    NonNullable<ToggleGroupPrimitive.ItemProps["children"]>
  >[0];
</script>

{#snippet fitted(said: Said)}
  <span aria-hidden="true" data-box></span>
  {@render children?.(said)}
  <span aria-hidden="true" data-box></span>
{/snippet}

<ToggleGroupPrimitive.Item
  class={cn(
    segmentedVariants({ compact }).segment(),
    "focus-fill hitbox pointer-coarse:hitbox:touch-area shrink-0 disabled:pointer-events-none disabled:opacity-50 [&_svg:not([class*='size-'])]:size-mark-size [&_svg]:pointer-events-none [&_svg]:shrink-0",
    fit &&
      "grid shrink content-center items-baseline grid-cols-[minmax(0,var(--mark-px))_max-content_minmax(0,var(--mark-px))] gap-0 px-0",
    className
  )}
  children={fit ? fitted : children}
  data-slot="toggle-group-item"
  {value}
  bind:ref
  {...restProps}
/>
