<script lang="ts" module>
  import { createContext } from "svelte";

  /** How a sheet's content closes its own sheet: a drag that lets it go. Null where nothing in it may. */
  const [closer, provideCloser] = createContext<() => (() => void) | null>();

  export { closer };
</script>

<script lang="ts">
  import { Dialog as SheetPrimitive } from "bits-ui";
  import { overlayRoot } from "../root-presence.svelte.js";

  let {
    open = $bindable(false),
    dismissible = true,
    onOpenChange,
    onOpenChangeComplete,
    ...restProps
  }: SheetPrimitive.RootProps & {
    /** Off: only its owner closes it (`open`), never Close, Escape, a press outside or a drag. */
    dismissible?: boolean;
  } = $props();

  const close = () => {
    open = false;
    onOpenChange?.(false);
  };
  provideCloser(() => (dismissible ? close : null));

  // Open whenever `open` is true, set before mount included, and its portal
  // in the page only while it is open or closing (root-presence).
  const root = overlayRoot(
    () => open,
    (value) => {
      if (!(value || dismissible)) {
        return;
      }
      open = value;
      onOpenChange?.(value);
    },
    () => onOpenChangeComplete
  );
</script>

<SheetPrimitive.Root
  bind:open={root.get, root.set}
  onOpenChangeComplete={root.complete}
  {...restProps}
/>
