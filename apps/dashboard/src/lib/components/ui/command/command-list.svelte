<script lang="ts">
  import { Command as CommandPrimitive } from "bits-ui";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: CommandPrimitive.ListProps = $props();

  // One ghost glides from item to item under the pointer and arrow keys.
  $effect(() => {
    if (ref) {
      return highlight({
        rows: "[data-menu-item]",
        hovered: "[data-selected]",
      })(ref);
    }
  });
</script>

<CommandPrimitive.List
  class={cn(
    "isolate no-scrollbar max-h-72 scroll-py-inside overflow-y-auto fold-flat overflow-x-hidden outline-none",
    className
  )}
  data-slot="command-list"
  bind:ref
  {...restProps}
/>
