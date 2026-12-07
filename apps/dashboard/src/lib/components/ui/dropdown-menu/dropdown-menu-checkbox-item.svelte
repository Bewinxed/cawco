<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import type { Snippet } from "svelte";
  import { tickVariants } from "#lib/components/ui/checkbox/checkbox.svelte";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { IconMinus, IconTick } from "#lib/icons.js";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    checked = $bindable(false),
    indeterminate = $bindable(false),
    class: className,
    children: childrenProp,
    ...restProps
  }: WithoutChildrenOrChild<DropdownMenuPrimitive.CheckboxItemProps> & {
    children?: Snippet;
  } = $props();
</script>

<DropdownMenuPrimitive.CheckboxItem
  class={cn(
    menuItemVariants(),
    "relative cursor-default select-none type-label outline-hidden data-[disabled]:pointer-events-none data-inset:ps-[calc(var(--mark-px)+1cap+var(--mark-gap))] data-[disabled]:opacity-50 [&_svg:not([class*='size-'])]:size-icon-16 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    className
  )}
  data-menu-item
  data-slot="dropdown-menu-checkbox-item"
  bind:checked
  bind:indeterminate
  bind:ref
  {...restProps}
>
  {#snippet children({ checked, indeterminate })}
    {@render childrenProp?.()}
    <!-- Its tick ends the row as a mark of the row's own box (`mark-icon`):
         its side room is the words', at a finger's height too, and it stands
         where a command item's tick and a submenu's chevron stand. -->
    <span
      class="mark-icon ms-auto grid place-items-center pointer-events-none"
      data-box
      data-slot="dropdown-menu-checkbox-item-indicator"
    >
      {#if indeterminate}
        <IconMinus />
      {:else}
        <IconTick class={tickVariants({ clock: "menu" })} data-on={checked} />
      {/if}
    </span>
  {/snippet}
</DropdownMenuPrimitive.CheckboxItem>
