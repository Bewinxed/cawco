<script lang="ts">
  import { Command as CommandPrimitive, useId } from "bits-ui";
  import { menuHeadingVariants } from "#lib/components/ui/menu-item/index.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    heading,
    value,
    ...restProps
  }: CommandPrimitive.GroupProps & {
    heading?: string;
  } = $props();
</script>

<CommandPrimitive.Group
  class={cn("overflow-hidden p-space-1 text-tx", className)}
  data-slot="command-group"
  value={value ?? heading ?? `----${useId()}`}
  bind:ref
  {...restProps}
>
  {#if heading}
    <!-- The floating surfaces' one section heading (menu-item
         `menuHeadingVariants`), as a dropdown menu's group heading. -->
    <CommandPrimitive.GroupHeading class={menuHeadingVariants()}>
      {heading}
    </CommandPrimitive.GroupHeading>
  {/if}
  <CommandPrimitive.GroupItems {children} />
</CommandPrimitive.Group>
