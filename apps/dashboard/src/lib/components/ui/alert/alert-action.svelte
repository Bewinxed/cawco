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

<!-- Under the words at the notice's bottom right, as a dialog's footer
     holds its buttons, at every width (the owner's pick, 2026-11-30, pin
     107): a row of its own after the words' rows, from the text keyline to
     the content edge, ending on that edge, one inset step under the words'
     last baseline. -->
<div
  class={cn(
    "col-start-2 -col-end-1 row-start-3 mt-space-3 flex flex-wrap justify-end gap-space-2",
    className
  )}
  data-slot="alert-action"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
