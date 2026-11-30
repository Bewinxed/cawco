<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<!-- Under the words, at the start of their column, while the notice is
     narrow; beside them from the container's `sm` width (448px of words,
     glyph and action), on the title's line: it spans the words' rows, so it
     shares the title's baseline (the lead grid's axis) without pushing the
     line under the title down. -->
<div
  class={cn(
    "col-start-2 mt-space-2 justify-self-start @sm/alert:col-start-3 @sm/alert:row-start-1 @sm/alert:row-span-2 @sm/alert:mt-0",
    className
  )}
  data-slot="alert-action"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
