<script lang="ts">
  import { Command as CommandPrimitive } from "bits-ui";
  import { markMenuEnds } from "#lib/components/ui/menu-item/index.js";
  import { cn } from "#lib/utils.js";

  type CommandRootApi = CommandPrimitive.Root;

  let {
    api = $bindable(null),
    ref = $bindable(null),
    value = $bindable(""),
    class: className,
    ...restProps
  }: CommandPrimitive.RootProps & {
    api?: CommandRootApi | null;
  } = $props();

  /* Its end rows follow its curve, the rows between join (menu-item/ends.ts). */
  $effect(() => {
    if (ref) {
      return markMenuEnds(ref);
    }
  });
</script>

<!-- No fill of its own: in a popover, a dialog or any surface it shows that
     surface's ground (its level on the ladder), on a page the page's. -->
<CommandPrimitive.Root
  class={cn(
    "flex size-full flex-col overflow-hidden fold-flat sc-concentric-sm p-rows text-tx",
    className
  )}
  data-slot="command"
  bind:this={api}
  bind:ref
  bind:value
  {...restProps}
/>
