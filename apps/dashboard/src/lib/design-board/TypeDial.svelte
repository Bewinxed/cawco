<script lang="ts">
  /**
   * The body-size dial's box (type-dial.ts): what it holds is set at the
   * body size the dial reads, every type role and the row worked from it
   * again on this box (theme.css `data-tokens`). Unset, the box sets
   * nothing and the product's own size stands.
   */
  import type { Snippet } from "svelte";

  let {
    args,
    children,
  }: {
    /** The story's own args, which the dial's value reaches as the person turns it. */
    args: { bodySize?: number };
    children: Snippet;
  } = $props();

  // A desk's body in CSS pixels, on the 4px grid's quarter steps (15, 16, 17).
  const bodySize = $derived(
    typeof args.bodySize === "number"
      ? `calc(var(--spacing) * ${args.bodySize / 4})`
      : undefined
  );
</script>

<div class="contents" data-tokens style:--body-size={bodySize}>
  {@render children()}
</div>
