<script lang="ts">
  /**
   * The spacing scale a story is drawn in (spacing-scale.ts): the product's
   * own, or the relationship scale (theme.css `--spacing-inside` to
   * `--spacing-sections`, and the inset ladder `steps-in`), which
   * relationship.css lays over the same components by their slots.
   */
  import "./relationship.css";
  import type { Snippet } from "svelte";

  let {
    args,
    children,
  }: {
    /** The story's own args, which a direction sets `spacing` on. */
    args: { spacing?: "today" | "relationship" };
    children: Snippet;
  } = $props();
</script>

<div class="contents" data-spacing={args.spacing}>{@render children()}</div>
