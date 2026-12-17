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

<div
  class={cn(
    "lead-words text-pretty type-body [[data-slot=alert-title]~&]:mt-inside [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-tx [&_p:not(:last-child)]:mb-groups",
    className
  )}
  data-slot="alert-description"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</div>
