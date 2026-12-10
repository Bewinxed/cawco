<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";
  import { tableColumn } from "./table.svelte";

  const tableHeadVariants = tv({
    base: "whitespace-nowrap px-space-3 text-start align-middle text-tx type-label in-data-[layout=ledger]:overflow-hidden in-data-[layout=ledger]:text-ellipsis",
    variants: {
      variant: {
        /**
         * A ledger's header band: the column head role (label, caps, the
         * caps tracking) in muted ink at the band's 32px, on the band's
         * surface, held at the top while the rows scroll under it
         * (DESIGN.md, Density: "a 32px header band"; ledger-header).
         */
        band: "type-label sticky top-0 h-control-sm ground-below text-tx-2 uppercase tracking-caps",
      },
      ...tableColumn,
    },
  });

  type TableHeadVariant = VariantProps<typeof tableHeadVariants>["variant"];
  type TableHeadEdge = VariantProps<typeof tableHeadVariants>["edge"];
  type TableHeadFold = VariantProps<typeof tableHeadVariants>["fold"];
  type TableHeadSize = VariantProps<typeof tableHeadVariants>["size"];
</script>

<script lang="ts">
  import type { HTMLThAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    variant,
    edge,
    fold,
    size,
    children,
    ...restProps
  }: WithElementRef<HTMLThAttributes> & {
    variant?: TableHeadVariant;
    edge?: TableHeadEdge;
    fold?: TableHeadFold;
    size?: TableHeadSize;
  } = $props();
</script>

<th
  class={cn(tableHeadVariants({ variant, edge, fold, size }), className)}
  data-slot="table-head"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</th>
