<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a group in a column that may shrink below its content. */
  const resizablePaneGroupVariants = tv({
    variants: {
      height: { shrink: "min-h-0" },
      /** A box of no layout of its own while the grid stands as the deck (PaneGrid `deck`): its groups' cards stand on the deck itself, over paneforge's inline flex. */
      deck: { true: "contents!" },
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
    ...restProps
  }: PaneGroupProps &
    ResizablePaneGroupLooks & {
      this?: PaneGroup;
    } = $props();

  /** The panes' shares, in percent, as paneforge lays them out. */
  export const getLayout = (): number[] => paneGroup?.getLayout() ?? [];
  /** Lays the panes out at `layout`'s shares, in percent (paneforge `setLayout`). */
  export const setLayout = (layout: number[]): void => {
    paneGroup?.setLayout(layout);
  };
</script>

<PaneGroup
  class={cn(
    "flex h-full w-full data-[direction=vertical]:flex-col",
    resizablePaneGroupVariants({ height, deck }),
    className
  )}
  data-slot="resizable-pane-group"
  bind:this={paneGroup}
  bind:ref
  {...restProps}
/>
