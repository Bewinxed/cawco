<script lang="ts">
  /**
   * One side of a change to a starting set, on its approval (core
   * permission-presentation.ts `setTables`, filled by the hub from the count
   * of calls: hub unused-trim.ts `standing`): its servers together, then its
   * skills, each group under one head with its count, so no item repeats its
   * kind. A set holds few servers and many skills: under the skills, the
   * servers were past the fold of the approval card, and nobody saw them.
   *
   * What leaves a set (a trim) is its names alone, by name, in as many
   * columns as the card has room for, so they start on shared edges. What joins a set (one that is new or gains items) is a
   * row each, the never-called first, with the fleet's last call of it (how
   * long ago, the exact time on hover) and how many sessions called it,
   * headed once; its caption says whose calls and over how long, which
   * "None" is read against. A name wraps whole, never cut, its later lines
   * stepped in: it is what the person approves. The items are the hub's;
   * nothing here is written by an agent.
   */
  import type { SetChangeTable } from "@cawco/core/permission-presentation";
  import { routinesWords as words } from "@cawco/core/words/routines";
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
     * The ask's only list: its lede already says what leaves, so that
     * caption is said to a screen reader alone. Beside a second list it
     * stands, telling what joins from what leaves.
     */
    alone?: boolean;
  } = $props();

  const captionId = $props.id();
  /** Its calls stand beside each item: on what joins the set. */
  const counted = $derived(table.change === "joins");

  const groups = $derived(
    (["server", "skill"] as const)
      .map((kind) => {
        const rows = table.rows.filter((row) => row.kind === kind);
        return {
          kind,
          rows: counted
            ? rows
            : rows.toSorted((a, b) => a.name.localeCompare(b.name)),
        };
      })
      .filter(({ rows }) => rows.length > 0)
  );
</script>

{#snippet head(kind: "server" | "skill", count: number)}
  {kind === "skill" ? words.groupSkills : words.groupServers}
  <span class="num ms-inside font-normal text-tx-2">{count}</span>
{/snippet}

<section
  data-change={table.change}
  data-slot="set-change"
  aria-labelledby={captionId}
  class="flex min-w-0 flex-col gap-items"
>
  <p
    class={["m-0 type-meta text-tx-2", alone && !counted && "sr-only"]}
    id={captionId}
  >
    {counted ? words.listedCaption(table.days) : words.unlistedCaption}
  </p>
  {#if counted}
    <Elevated look="panel" flush
      ><div class="pb-inside">
        <Table.Root aria-labelledby={captionId} layout="fit">
          {#each groups as { kind, rows }, at (kind)}
            <Table.Body>
              <Table.Row variant="unruled">
                <Table.Head
                  rule={at > 0 ? "top" : undefined}
                  size="rest"
                  variant="group">{@render head(kind, rows.length)}</Table.Head
                >
                <!-- The columns are headed once, over the first group. -->
                <Table.Head rule={at > 0 ? "top" : undefined} variant="column"
                  ><span class={[at > 0 && "sr-only"]}
                    >{words.columnLastCall}</span
                  ></Table.Head
                >
                <Table.Head
                  edge="end"
                  rule={at > 0 ? "top" : undefined}
                  variant="column"
                  ><span class={[at > 0 && "sr-only"]}
                    >{words.columnSessions}</span
                  ></Table.Head
                >
              </Table.Row>
              {#each rows as row (row.name)}
                <Table.Row data-set-row variant="unruled">
                  <Table.Cell size="rest" variant="ledger-compact">
                    <code class="block ps-items -indent-2 type-code text-tx"
                      >{row.name}</code
                    >
                  </Table.Cell>
                  <Table.Cell variant="ledger-compact">
                    {#if row.lastAt === null}
                      {words.noCall}
                    {:else}
                      <time
                        datetime={new Date(row.lastAt).toISOString()}
                        title={exactOf(row.lastAt)}>{since(row.lastAt)}</time
                      >
                    {/if}
                  </Table.Cell>
                  <Table.Cell edge="end" variant="ledger-compact"
                    >{row.sessions}</Table.Cell
                  >
                </Table.Row>
              {/each}
            </Table.Body>
          {/each}
        </Table.Root>
      </div></Elevated
    >
  {:else}
    <Elevated look="panel"
      ><div class="@container flex flex-col gap-items">
        {#each groups as { kind, rows } (kind)}
          {const headId = `${captionId}-${kind}`}
          <div class="flex min-w-0 flex-col gap-inside">
            <p class="m-0 type-label text-tx" id={headId}>
              {@render head(kind, rows.length)}
            </p>
            <ul
              class="m-0 min-w-0 list-none columns-2 gap-x-items p-0 @tiles-pair:columns-3 @tiles-pair:gap-x-groups"
              aria-labelledby={headId}
            >
              {#each rows as row (row.name)}
                <li
                  data-set-row
                  class="break-inside-avoid ps-items -indent-2 wrap-anywhere type-code text-tx"
                >
                  {row.name}
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      </div></Elevated
    >
  {/if}
</section>
