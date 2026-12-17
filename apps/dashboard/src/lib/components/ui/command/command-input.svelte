<script lang="ts">
  import { Command as CommandPrimitive } from "bits-ui";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { IconSearch } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    value = $bindable(""),
    ...restProps
  }: CommandPrimitive.InputProps = $props();
</script>

<div class="px-inside pb-inside pb-0" data-slot="command-input-wrapper">
  <InputGroup.Root>
    <CommandPrimitive.Input
      class={cn(
        "w-full type-label disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      data-slot="command-input"
      {value}
      {...restProps}
    >
      {#snippet child({ props })}
        <InputGroup.Input {...props} bind:ref bind:value />
      {/snippet}
    </CommandPrimitive.Input>
    <InputGroup.Addon>
      <IconSearch class="size-icon-16 shrink-0 opacity-50" />
    </InputGroup.Addon>
  </InputGroup.Root>
</div>
