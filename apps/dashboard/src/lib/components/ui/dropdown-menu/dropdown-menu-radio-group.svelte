<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";

  // Its value starts where bits-ui's own starts (menu-radio-group's
  // `$bindable("")`): a caller that names none hands no `undefined` on, which
  // `bind:value` into a prop with a fallback refuses (props_invalid_value).
  let {
    ref = $bindable(null),
    value = $bindable(""),
    ...restProps
  }: DropdownMenuPrimitive.RadioGroupProps = $props();
</script>

<DropdownMenuPrimitive.RadioGroup
  data-slot="dropdown-menu-radio-group"
  bind:ref
  bind:value
  {...restProps}
/>
