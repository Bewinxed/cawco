<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
  import { menuRoot } from "../frame-press.svelte.js";

  let {
    open = $bindable(false),
    ...restProps
  }: ContextMenuPrimitive.RootProps = $props();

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

<ContextMenuPrimitive.Root bind:open {...restProps} />
