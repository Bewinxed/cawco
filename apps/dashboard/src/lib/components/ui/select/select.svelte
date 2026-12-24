<script lang="ts">
  import { Select as SelectPrimitive } from "bits-ui";
  import { menuRoot } from "../frame-press.svelte.js";

  let {
    open = $bindable(false),
    value = $bindable(),
    ...restProps
  }: SelectPrimitive.RootProps = $props();

  // A press on a framed page under it shuts it (frame-press).
  menuRoot({
    get open() {
      return open;
    },
    shut: () => {
      open = false;
      restProps.onOpenChange?.(false);
    },
  });
</script>

<SelectPrimitive.Root bind:open bind:value={value as never} {...restProps} />
