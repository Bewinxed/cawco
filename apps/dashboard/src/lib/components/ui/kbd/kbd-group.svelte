<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import Kbd from "./kbd.svelte";
  import { keysOf } from "./keys.js";

  let {
    ref = $bindable(null),
    class: className,
    keys,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLElement>> & {
    /** A hint's keys as it writes them (`⇧⌘N`, `⌘ K`), a cap each (keys.ts). */
    keys?: string;
  } = $props();
</script>

<kbd
  class={cn("inline-flex items-center gap-space-1", className)}
  data-slot="kbd-group"
  bind:this={ref}
  {...restProps}
>
  {#if keys}
    {#each keysOf(keys) as key, at (at)}
      <Kbd name={key} />
    {/each}
  {/if}
  {@render children?.()}
</kbd>
