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
     glyph and action), centred on the title and its line. -->
<div
  class={cn(
    "col-start-[-2] mt-space-1 justify-self-start @sm/alert:col-start-[-1] @sm/alert:row-start-1 @sm/alert:mt-0 @sm/alert:self-center @sm/alert:row-span-(--alert-rows)",
    className
  )}
  data-slot="alert-action"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
