<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a group in a column that may shrink below its content. */
  const resizablePaneGroupVariants = tv({
    variants: {
      height: { shrink: "min-h-0" },
      /** A box of no layout of its own while the grid stands as the deck (PaneGrid `deck`): its groups' cards stand on the deck itself, over paneforge's inline flex. */
      deck: { true: "contents!" },
      /** The same on the narrow side of the app's line alone (`narrow:`), while the server's paint stands (PaneGrid `sides`). */
      narrowDeck: { true: "narrow:contents!" },
    },
  });

  type ResizablePaneGroupLooks = VariantProps<
    typeof resizablePaneGroupVariants
  >;
</script>

<script lang="ts">
  import { PaneGroup, type PaneGroupProps } from "paneforge";
  import { cn } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    this: paneGroup = $bindable(),
    class: className,
    height,
    deck,
    narrowDeck,
    ...restProps
  }: PaneGroupProps &
    ResizablePaneGroupLooks & {
      this?: PaneGroup;
    } = $props();
</script>

<PaneGroup
  class={cn(
    "flex h-full w-full data-[direction=vertical]:flex-col",
    resizablePaneGroupVariants({ height, deck, narrowDeck }),
    className
  )}
  data-slot="resizable-pane-group"
  bind:this={paneGroup}
  bind:ref
  {...restProps}
/>
