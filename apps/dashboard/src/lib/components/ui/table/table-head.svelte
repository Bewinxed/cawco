<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";
  import { tableColumn } from "./table.svelte";

  const tableHeadVariants = tv({
    base: "whitespace-nowrap px-inset text-start align-middle text-tx type-label in-data-[layout=ledger]:overflow-hidden in-data-[layout=ledger]:text-ellipsis",
    variants: {
      variant: {
        /**
         * A ledger's header band: the column head role (label, caps, the
         * caps tracking) in muted ink at the band's 32px, on the band's
         * surface, held at the top while the rows scroll under it
         * (DESIGN.md, Density: "a 32px header band"; ledger-header).
         */
        band: "type-label sticky top-0 h-control-sm ground-below text-tx-2 uppercase tracking-caps",
        /** A group's head in a dense ledger (`ledger-compact`): its rows' kind, once. */
        group: "align-baseline leading-row-compact",
        /** A column's head on that line, in the cells' own role. */
        column:
          "px-0 pe-inset align-baseline type-meta leading-row-compact text-tx-2",
      },
      rule: {
        /** A hairline over the head: a group after the first. */
        top: "border-t border-t-ui",
      },
      ...tableColumn,
    },
  });

  type TableHeadVariant = VariantProps<typeof tableHeadVariants>["variant"];
  /** What a head of a dense ledger heads, for a screen reader. */
  const SCOPE: Partial<
    Record<NonNullable<TableHeadVariant>, "col" | "rowgroup">
  > = { group: "rowgroup", column: "col" };
  type TableHeadEdge = VariantProps<typeof tableHeadVariants>["edge"];
  type TableHeadFold = VariantProps<typeof tableHeadVariants>["fold"];
  type TableHeadHolds = VariantProps<typeof tableHeadVariants>["holds"];
  type TableHeadSize = VariantProps<typeof tableHeadVariants>["size"];
  type TableHeadRule = VariantProps<typeof tableHeadVariants>["rule"];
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
    rule,
    holds,
    children,
    ...restProps
  }: WithElementRef<HTMLThAttributes> & {
    variant?: TableHeadVariant;
    edge?: TableHeadEdge;
    fold?: TableHeadFold;
    size?: TableHeadSize;
    rule?: TableHeadRule;
    holds?: TableHeadHolds;
  } = $props();
</script>

<th
  class={cn(
    tableHeadVariants({ variant, edge, fold, size, rule, holds }),
    className
  )}
  data-slot="table-head"
  scope={SCOPE[variant ?? "band"]}
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</th>
