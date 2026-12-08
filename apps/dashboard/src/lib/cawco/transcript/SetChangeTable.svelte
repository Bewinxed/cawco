<script lang="ts">
  import type { SetChangeTable } from "@cawco/core/permission-presentation";
  import { routinesWords as words } from "@cawco/core/words/routines";
  /**
   * One side of a change to a starting set, on its approval (core
   * permission-presentation.ts `setTables`, filled by the hub from the count
   * of calls: hub unused-trim.ts `standing`): a ledger of the kit's own
   * Table, one row per skill or server, the never-called first. What joins
   * a set (a set that is new or gains items) is drawn with every session's
   * calls on the fleet; what leaves it (a trim), with the set's own
   * sessions' calls. Item (its name, and whether it is a skill or a
   * server), Last call (how long ago, the exact time on hover; "None in 120
   * days" for one no session counted called) and Sessions (how many of
   * those sessions called it). Last call and Sessions stand at their
   * content's width; Item takes the rest, and its name, wrapping whole, is
   * what gives way on a phone (the kit's `fit` ledger). The rows are the
   * hub's; nothing here is written by an agent.
   */
  import { reviewCalls } from "#lib/cawco/review-calls.svelte.js";
  import { exactOf } from "#lib/cawco/routines/schedule.js";
  import { since } from "#lib/cawco/rules.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import * as Table from "#lib/components/ui/table/index.js";

  let {
    table,
    alone = false,
  }: {
    table: SetChangeTable;
    /**
     * The ask's only table: its lede and its columns already say what it
     * holds, so its caption is said to a screen reader alone. Beside a
     * second table the caption stands, telling what joins from what leaves.
     */
    alone?: boolean;
  } = $props();

  const captionId = $props.id();
  /** Its Last call and Sessions columns: on an unlist every row says the same, so the open unlist-columns call may cut them there. */
  const counted = $derived(
    !(reviewCalls.unlistColumns === "cut-unlist" && table.change === "leaves")
  );
</script>

<section
  data-change={table.change}
  data-slot="set-change"
  aria-labelledby={captionId}
  class="flex min-w-0 flex-col gap-space-2"
>
  <p class={["m-0 type-meta text-tx-2", alone && "sr-only"]} id={captionId}>
    {table.change === "joins"
      ? words.listedCaption(table.days)
      : words.unlistedCaption(table.days)}
  </p>
  <Elevated look="panel" flush>
    <Table.Root aria-labelledby={captionId} layout="fit">
      <Table.Header>
        <Table.Row variant="band">
          <Table.Head
            edge={counted ? undefined : "end"}
            size="rest"
            variant="band">{words.columnItem}</Table.Head
          >
          {#if counted}
            <Table.Head variant="band">{words.columnLastCall}</Table.Head>
            <Table.Head edge="end" variant="band"
              >{words.columnSessions}</Table.Head
            >
          {/if}
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each table.rows as row (`${row.kind}:${row.name}`)}
          <Table.Row data-set-row variant="unruled">
            <Table.Cell
              edge={counted ? undefined : "end"}
              rule="top"
              size="rest"
              variant="ledger-wraps"
            >
              <!-- The name wraps whole where the column runs short, its kind
                   after its last line, or on a line of its own where that
                   has no room. -->
              <code class="me-space-2 type-code text-tx">{row.name}</code><wbr
              /><span class="text-tx-2"
                >{row.kind === "skill"
                  ? words.kindSkill
                  : words.kindServer}</span
              >
            </Table.Cell>
            {#if counted}
              <Table.Cell rule="top" variant="ledger">
                {#if row.lastAt === null}
                  <span class="text-tx-2">{words.noCallIn(table.days)}</span>
                {:else}
                  <time
                    class="num"
                    datetime={new Date(row.lastAt).toISOString()}
                    title={exactOf(row.lastAt)}>{since(row.lastAt)}</time
                  >
                {/if}
              </Table.Cell>
              <Table.Cell edge="end" rule="top" variant="ledger">
                <span class="num">{row.sessions}</span>
              </Table.Cell>
            {/if}
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Elevated>
</section>
