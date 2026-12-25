<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";
  import { tableColumn } from "./table.svelte";

  const tableCellVariants = tv({
    base: "whitespace-nowrap px-inset py-items align-middle tabular-nums in-data-[layout=ledger]:overflow-hidden in-data-[layout=ledger]:text-ellipsis",
    variants: {
      variant: {
        /*
         * A ledger's rows (ledger, list and view cells) stand at the 44px
         * row pitch (DESIGN.md, Density) and set their figures tabular: a
         * role's `font` shorthand resets the table's tabular numerals, and
         * `num` restores them (The Tabular Figure Rule: "Tables get tabular
         * numerals by default").
         */
        /** A list row's cell: meta text on the row's own spacing. */
        list: "type-meta num h-control-lg px-inset py-items text-tx-2",
        /** A list cell that wells while its group (`group`) is open. */
        "list-opens":
          "type-meta num h-control-lg px-inset py-items text-tx-2 group-state-open:ground-below",
        /**
         * A row's detail across the table under it (`colspan`): what it
         * holds pads itself and wraps, and it wells with its row while its
         * group (`group`) is open, as `list-opens` does.
         */
        detail: "p-0 whitespace-normal group-state-open:ground-below",
        /** A ledger's cell: the row's height holds it, no block padding. */
        ledger: "type-meta num h-control-lg px-inset py-0 text-tx-2",
        /**
         * A ledger's cell whose words wrap (a `fit` ledger's `rest`
         * column), on the row's spacing, so a row its words make taller
         * keeps room at its rules.
         */
        "ledger-wraps":
          "type-meta num h-control-lg px-inset py-items text-tx-2",
        /**
         * A dense ledger's cell, read down a long list and never pressed: a
         * 24px row, one inset between its columns, its words wrapping whole
         * in its `rest` column and every cell on the row's first line.
         */
        "ledger-compact":
          "type-meta num h-6 px-0 pe-inset py-0 align-baseline leading-code text-tx-2 first:ps-inset",
        /*
         * Where its table stacks (table.svelte `tableCards`), a ledger
         * cell drops its box in the card: a block of auto size, no padding
         * or border.
         */
        /** A ledger cell over a hairline. */
        "ledger-stacks":
          "type-meta num h-control-lg border-b border-b-ui px-inset py-0 text-tx-2",
        /**
         * A ledger cell of a pickable row (`group/row`), its hairline gone on
         * the last row, its row's picked fill on it in the ledger.
         */
        "ledger-picks-stacks":
          "type-meta num h-control-lg border-b border-b-ui px-inset py-0 text-tx-2 group-last/row:border-b-none group-data-picked/row:bg-ui",
        /** A generated view's cell, label text over a hairline. */
        view: "type-label num h-control-lg border-b border-b-ui px-inset text-tx-2",
        /** A generated view's lead column, on the row's spacing; its words wrap. */
        "view-lead":
          "type-label num h-control-lg whitespace-normal border-b border-b-ui px-inset py-items text-tx-2",
        /** A generated table's other cells whose words wrap (an agent's block), on the row's spacing. */
        "view-wraps":
          "type-label num h-control-lg whitespace-normal border-b border-b-ui px-inset py-items text-tx-2",
      },
      rule: {
        /** A hairline over the cell. */
        top: "border-t border-t-ui",
      },
      ...tableColumn,
    },
  });

  type TableCellVariant = VariantProps<typeof tableCellVariants>["variant"];
  type TableCellRule = VariantProps<typeof tableCellVariants>["rule"];
  type TableCellEdge = VariantProps<typeof tableCellVariants>["edge"];
  type TableCellFold = VariantProps<typeof tableCellVariants>["fold"];
  type TableCellSettle = VariantProps<typeof tableCellVariants>["settle"];
  type TableCellSize = VariantProps<typeof tableCellVariants>["size"];
  type TableCellHolds = VariantProps<typeof tableCellVariants>["holds"];
  type TableCellCard = VariantProps<typeof tableCellVariants>["card"];
</script>

<script lang="ts">
  import type { HTMLTdAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { cardOf, getTableContext } from "./table.svelte";

  let {
    ref = $bindable(null),
    class: className,
    variant,
    rule,
    edge,
    fold,
    settle,
    size,
    holds,
    inCard,
    children,
    ...restProps
  }: WithElementRef<HTMLTdAttributes> & {
    variant?: TableCellVariant;
    rule?: TableCellRule;
    edge?: TableCellEdge;
    fold?: TableCellFold;
    settle?: TableCellSettle;
    size?: TableCellSize;
    holds?: TableCellHolds;
    /** What it is in the phone card (`tableColumn.card`). */
    inCard?: TableCellCard;
  } = $props();

  const table = getTableContext();
  const card = $derived(
    variant ? cardOf(table.stacks)?.cell[variant] : undefined
  );
</script>

<!-- The fold and the card part after the card's own classes: a column
     folded or lent in the card stays so where the card makes its cells
     blocks. -->
<td
  class={cn(
    tableCellVariants({ variant, rule, edge, settle, size, holds }),
    card,
    fold && tableColumn.fold[fold],
    inCard && tableColumn.card[inCard],
    className
  )}
  data-slot="table-cell"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</td>
