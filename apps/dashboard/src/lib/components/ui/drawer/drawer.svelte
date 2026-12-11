<script lang="ts">
  import { Drawer as DrawerPrimitive } from "vaul-svelte";
  import { overlayRoot } from "../root-presence.svelte.js";

  /**
   * vaul's own keyboard handling is off for every sheet: it writes a height
   * and a bottom on the sheet without reading where the visual viewport
   * starts, which iOS Safari moves, so a sheet ends up half its size with its
   * top above the screen (emilkowalski/vaul#619). `drawer-content` places a
   * sheet in the visible viewport instead.
   */
  let {
    shouldScaleBackground = true,
    repositionInputs = false,
    open = $bindable(false),
    activeSnapPoint = $bindable(null),
    onOpenChangeComplete,
    ...restProps
  }: DrawerPrimitive.RootProps = $props();

  // vaul's Root is bits-ui's Dialog: open whenever `open` is true, set
  // before mount included, and whether it is open or closing said to its
  // content (root-presence): a kept sheet rests once its exit has played.
  const root = overlayRoot(
    () => open,
    (value) => {
      open = value;
    },
    () => onOpenChangeComplete
  );
</script>

<DrawerPrimitive.Root
  {repositionInputs}
  {shouldScaleBackground}
  bind:activeSnapPoint
  bind:open={root.get, root.set}
  onOpenChangeComplete={root.complete}
  {...restProps}
/>
