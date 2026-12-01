<script lang="ts">
  /**
   * Tasks as a ledger with the view's own columns: TanStack Table over the
   * rows the view gives it (a Query of the tasks tool, or part of one),
   * drawn in the ledger's markup. A row opens its task.
   */
  import { isRecord } from "@cawco/core/is-record";
  import type { ViewTaskRow } from "@cawco/core/task-views";
  import { createTable, tableFeatures } from "@tanstack/svelte-table";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import * as Table from "#lib/components/ui/table/index.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import { fieldText, rowsOf, taskRowsOf, viewContext } from "./context";
  import type { OpenUIRenderProps } from "./OpenUiRenderer.svelte";

  let { props }: OpenUIRenderProps<{ rows: unknown; columns: unknown }> =
    $props();
  const view = viewContext();

  const data = $derived(taskRowsOf(props.rows));
  const columnList = $derived(
    rowsOf(props.columns).flatMap((column) => {
      if (!(isRecord(column) && typeof column.field === "string")) {
        return [];
      }
      const { field } = column;
      return [
        {
          id: field,
          header: typeof column.label === "string" ? column.label : field,
          accessorFn: (task: ViewTaskRow) => fieldText(task, field),
        },
      ];
    })
  );
  const features = tableFeatures({});
  const table = createTable({
    features,
    get columns() {
      return columnList;
    },
    getRowId: (task: ViewTaskRow) => task.id,
    get data() {
      return data;
    },
  });

  function open(event: MouseEvent, id: string) {
    if (!plainClick(event)) {
      return;
    }
    event.preventDefault();
    view.onopen(id);
  }
</script>

<Elevated look="panel" flush data-slot="ledger">
  <Table.Root fadeEdges ghostRows="tbody tr">
    <Table.Header>
      {#each table.getHeaderGroups() as group (group.id)}
        <Table.Row variant="band">
          {#each group.headers as header (header.id)}
            <!-- biome-ignore-start lint/a11y/noHeaderScope: Table.Head renders a real <th>; biome only sees the component tag -->
            <Table.Head scope="col" variant="band"
              >{header.column.columnDef.header}</Table.Head
            >
            <!-- biome-ignore-end lint/a11y/noHeaderScope: the head above -->
          {/each}
        </Table.Row>
      {/each}
    </Table.Header>
    <Table.Body>
      {#each table.getRowModel().rows as row (row.id)}
        <Table.Row data-view-table-row class="relative">
          {#each row.getAllCells() as cell, i (cell.id)}
            <Table.Cell
              class={i === 0 ? "min-w-(--min-w)" : undefined}
              style={i === 0 ? "--min-w: calc(var(--spacing) * 36)" : undefined}
              variant={i === 0 ? "view-lead" : "view"}
            >
              {#if i === 0}
                <a
                  data-slot="cell-link"
                  class="type-label text-tx no-underline after:absolute after:inset-0"
                  href={view.hrefOf(row.original.id)}
                  onclick={(event) => open(event, row.original.id)}
                  >{String(cell.getValue())}</a
                >
              {:else}
                {String(cell.getValue())}
              {/if}
            </Table.Cell>
          {/each}
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</Elevated>
