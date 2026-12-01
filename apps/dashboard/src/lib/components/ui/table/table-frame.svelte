<script lang="ts">
  /**
   * The kit's Table in a frame of its own (its states file's): a header
   * band over rows of cells, as the machine ledger composes it: a ledger
   * whose lead column takes the room its lesser columns leave, each of
   * those at its own width, and whose rows become cards where the lead's
   * name no longer fits beside them, under a 424px ledger
   * (`stacks="narrow"`): the lead cell the card's first line, each other
   * cell under it with its heading, as a view's table does.
   */
  import * as Table from "./index.js";

  let {
    label,
    columns,
    rows,
  }: {
    /** The table's name, for the screen reader. */
    label: string;
    /** Each column's heading, and a lesser column's width in spacing steps. */
    columns: { head: string; width?: number }[];
    /** Each row's cells, in the columns' order. */
    rows: string[][];
  } = $props();
</script>

<div class="w-full min-w-0">
  <Table.Root
    aria-label={label}
    layout="ledger"
    stacks="narrow"
    style="--card-cols: minmax(0, 1fr)"
  >
    <Table.Header>
      <Table.Row variant="band">
        {#each columns as column (column.head)}
          <Table.Head
            class={column.width ? "w-(--w)" : undefined}
            style={column.width
              ? `--w: calc(var(--spacing) * ${column.width})`
              : undefined}
            variant="band">{column.head}</Table.Head
          >
        {/each}
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each rows as row, at (row[0])}
        <Table.Row variant="stacks">
          {#each row as cell, index (columns[index]?.head)}
            <Table.Cell rule={at > 0 ? "top" : undefined} variant="ledger">
              {#if index > 0}
                <!-- Its heading, in the card only: the band is hidden there. -->
                <span class="me-space-2 hidden @max-sm/table:inline"
                  >{columns[index]?.head}</span
                >
              {/if}
              <!-- The row's name wraps whole, never cut, at a hostname's
                   own breaks (its hyphens), as the machine ledger's does. -->
              <span
                class={index === 0
                  ? "type-label whitespace-normal wrap-break-word text-tx"
                  : "@max-sm/table:text-tx"}>{cell}</span
              >
            </Table.Cell>
          {/each}
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</div>
