<script lang="ts">
  import type { ProjectSpend } from "@cawco/core/project-conversation";
  import type { Snippet } from "svelte";
  import StatTile from "#lib/cawco/StatTile.svelte";
  import { usd } from "#lib/cawco/usage.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import * as Table from "#lib/components/ui/table/index.js";

  /**
   * What one project's spend shows once read: five tiles and the month's
   * ledger. Takes the read and what the tiles say of it; the controls that
   * change the budget stand in the two action snippets, so the piece can be
   * drawn alone (the skeleton's fixture) and live (ProjectSpend.svelte).
   */
  let {
    spend,
    projectId,
    projectName,
    leadOn,
    capTone,
    capUnit,
    capValue,
    budgetLine,
    capAction,
    budgetAction,
  }: {
    spend: ProjectSpend;
    projectId: string;
    projectName: string;
    leadOn: boolean | null;
    capTone: "neutral" | "caution" | "bad";
    capUnit: string | undefined;
    capValue: string;
    budgetLine: string;
    capAction?: Snippet;
    budgetAction?: Snippet;
  } = $props();

  const STATE_WORD: Record<string, string> = {
    done: "landed",
    failed: "failed",
    cancelled: "stopped",
    running: "working",
    starting: "working",
  };
</script>

{#snippet band(title: string, count: string, last: string)}
  <!-- A ledger section's title row: what it lists, its count, its spend
       and its last word. -->
  <Table.Header section>
    <Table.Row variant="band">
      <!-- biome-ignore-start lint/a11y/noHeaderScope: Table.Head renders a real <th> -->
      <Table.Head variant="band" scope="col">{title}</Table.Head>
      <Table.Head
        class="w-(--w)"
        style="--w: calc(var(--spacing) * 32)"
        variant="band"
        scope="col">{count}</Table.Head
      >
      <Table.Head
        edge="end"
        class="w-(--w)"
        style="--w: calc(var(--spacing) * 24)"
        variant="band"
        scope="col">Spent</Table.Head
      >
      <Table.Head
        data-col-last
        edge="end"
        class="w-(--w)"
        style="--w: calc(var(--spacing) * 24)"
        variant="band"
        scope="col">{last}</Table.Head
      >
      <!-- biome-ignore-end lint/a11y/noHeaderScope: Table.Head renders a real <th> -->
    </Table.Row>
  </Table.Header>
{/snippet}

{#snippet summaryRow(label: string, amount: number)}
  <Table.Row data-project-spend-row class="relative" variant="stacks">
    <Table.Cell variant="ledger-stacks" class="@max-phone/table:col-span-full"
      ><span
        data-slot="name"
        class="type-label block truncate text-tx no-underline">{label}</span
      ></Table.Cell
    >
    <Table.Cell
      variant="ledger-stacks"
      class="w-(--w)"
      style="--w: calc(var(--spacing) * 32)"
    ></Table.Cell>
    <Table.Cell
      data-num
      edge="end"
      variant="ledger-stacks"
      class="w-(--w)"
      style="--w: calc(var(--spacing) * 24)">{usd(amount)}</Table.Cell
    >
    <Table.Cell
      data-col-last
      edge="end"
      variant="ledger-stacks"
      class="w-(--w)"
      style="--w: calc(var(--spacing) * 24)"
    ></Table.Cell>
  </Table.Row>
{/snippet}

<div class="flex flex-col gap-space-4">
  <div class="grid grid-cols-stat-tiles gap-space-3">
    <StatTile label="Today" value={usd(spend.todayUsd)} />
    <StatTile label="This month" value={usd(spend.monthUsd)} />
    <StatTile
      label="Caw, this month"
      unit={leadOn === false ? "events off" : undefined}
      value={usd(spend.caw.monthUsd)}
    />
    <StatTile
      label="Budget"
      tone={capTone}
      unit={capUnit}
      value={capValue}
      action={capAction}
    />
    <StatTile label="Each attempt" value={budgetLine} action={budgetAction} />
  </div>

  {#if spend.monthUsd > 0 || spend.attempts.length > 0}
    <!-- This month's ledger: the attempts, the project's
         conversations, every other session, and their total, which is
         the This month tile. -->
    <Elevated look="panel" flush data-slot="ledger">
      <!-- Under 640px each row is a card: its name across it, then its
           count, spend and last word; each band stays as its section's
           title. -->
      <Table.Root
        layout="ledger"
        stacks="phone"
        style="--card-cols: minmax(0, 1fr) auto auto"
      >
        {#if spend.attempts.length > 0}
          {@render band("Attempts", "Tries", "Now")}
          <Table.Body>
            {#each spend.attempts as attempt (attempt.taskId)}
              <Table.Row
                data-project-spend-row
                class="relative"
                variant="stacks"
              >
                <Table.Cell
                  variant="ledger-stacks"
                  class="@max-phone/table:col-span-full"
                >
                  <a
                    data-slot="name"
                    class="type-label block truncate text-tx no-underline after:absolute after:inset-0"
                    href="/project/{encodeURIComponent(
                      projectId
                    )}?task={attempt.taskId}"
                    >{attempt.title}<span
                      data-slot="id"
                      class="type-code liga-none ms-space-2 text-tx-2"
                      >{attempt.taskId}</span
                    ></a
                  >
                </Table.Cell>
                <Table.Cell
                  data-num
                  variant="ledger-stacks"
                  class="w-(--w)"
                  style="--w: calc(var(--spacing) * 32)"
                  >{attempt.attempts}
                  {attempt.attempts === 1 ? "attempt" : "attempts"}</Table.Cell
                >
                <Table.Cell
                  data-num
                  edge="end"
                  variant="ledger-stacks"
                  class="w-(--w)"
                  style="--w: calc(var(--spacing) * 24)"
                  >{usd(attempt.usd)}</Table.Cell
                >
                <Table.Cell
                  data-col-last
                  edge="end"
                  variant="ledger-stacks"
                  class="w-(--w)"
                  style="--w: calc(var(--spacing) * 24)"
                  >{STATE_WORD[attempt.state] ?? attempt.state}</Table.Cell
                >
              </Table.Row>
            {/each}
          </Table.Body>
        {/if}
        <Table.Body>
          {#if spend.caw.monthUsd > 0}
            {@render summaryRow("Conversations", spend.caw.monthUsd)}
          {/if}
          {#if spend.others.monthUsd > 0}
            {@render summaryRow("Other sessions", spend.others.monthUsd)}
          {/if}
          {@render summaryRow("This month", spend.monthUsd)}
        </Table.Body>
      </Table.Root>
    </Elevated>
  {:else}
    <p data-slot="note" class="type-meta text-tx-2">
      No spend on {projectName} yet. The first wake or attempt shows up here.
    </p>
  {/if}
</div>
