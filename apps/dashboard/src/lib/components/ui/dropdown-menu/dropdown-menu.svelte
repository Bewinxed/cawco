<script lang="ts">
  import { DropdownMenu as DropdownMenuPrimitive } from "bits-ui";
  import { menuRoot } from "../frame-press.svelte.js";

  let {
    open = $bindable(false),
    ...restProps
  }: DropdownMenuPrimitive.RootProps = $props();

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

<DropdownMenuPrimitive.Root bind:open {...restProps} />
