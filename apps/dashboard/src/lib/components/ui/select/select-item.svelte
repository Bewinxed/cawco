<script lang="ts">
  import { Select as SelectPrimitive } from "bits-ui";
  import { tickVariants } from "#lib/components/ui/checkbox/checkbox.svelte";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { IconTick } from "#lib/icons.js";
  import { cn, type WithoutChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    value,
    label,
    children: childrenProp,
    ...restProps
  }: WithoutChild<SelectPrimitive.ItemProps> = $props();
</script>

<SelectPrimitive.Item
  class={cn(
    menuItemVariants(),
    "relative cursor-default select-none whitespace-nowrap type-label outline-hidden data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg:not([class*='size-'])]:size-icon-16 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    className
  )}
  data-menu-item
  data-row-lit={false}
  data-slot="select-item"
  {value}
  bind:ref
  {...restProps}
>
  {#snippet children({ selected, highlighted })}
    <!-- The item's own words and marks, straight on its mark box. -->
    {#if childrenProp}
      {@render childrenProp({ selected, highlighted })}
    {:else}
      <span>{label || value}</span>
    {/if}
    <!-- Its tick ends the row as a mark of the row's own box (`mark-icon`):
         its side room is the words', at a finger's height too, and it stands
         where a dropdown item's and a command item's tick stand. -->
    <span class="mark-icon ms-auto grid place-items-center" data-box>
      <IconTick class={tickVariants({ clock: "menu" })} data-on={selected} />
    </span>
  {/snippet}
</SelectPrimitive.Item>
