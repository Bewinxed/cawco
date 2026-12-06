<script lang="ts">
  /**
   * Home, shape C: the fleet as a roster (tsk-652). What needs you leads
   * in a short list, each thing decided where it stands (NeedDecide).
   * Under it the accounts' limits, then each machine with the sessions it
   * runs, so a machine that went away takes its sessions with it in plain
   * sight: its name says how long it has been away, and its rows stand
   * dimmed. On a desk the machines stand side by side as columns, the rail
   * beside them listing sessions by project.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Row, RowList } from "#lib/components/ui/row/index.js";
  import { IconPlus } from "#lib/icons.js";
  import OsMark from "../../OsMark.svelte";
  import UsageMeter from "../../UsageMeter.svelte";
  import HomeRow from "./HomeRow.svelte";
  import type { ShapeFleet, ShapeNeed, ShapeVerdict } from "./home-shape";
  import NeedDecide from "./NeedDecide.svelte";

  let {
    fleet,
    wide = false,
    onanswer,
    onstart,
  }: {
    fleet: ShapeFleet;
    wide?: boolean;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    onstart: () => void;
  } = $props();

  const hrefOf = (need: ShapeNeed): string =>
    need.sessionId ? `/session/${need.sessionId}` : "/project/p-cockpit";

  const byMachine = $derived(
    fleet.machines.map((machine) => ({
      machine,
      sessions: fleet.sessions.filter((one) => one.machine === machine.name),
    }))
  );
  const count = (n: number): string =>
    n === 1 ? "1 session" : `${n} sessions`;
</script>

<section
  aria-label="Home"
  class={[
    "flex min-h-full min-w-0 flex-auto flex-col bg-bg-2",
    wide ? "px-space-6 pt-page-top pb-space-8" : "px-space-4 pt-space-4",
  ]}
  data-shape="roster"
>
  <div class="flex w-full flex-col gap-space-6">
    <div class="flex w-full max-w-measure flex-col gap-space-6">
      {#if fleet.needs.length > 0}
        <section
          aria-labelledby="roster-needs"
          class="flex flex-col gap-space-2"
        >
          <h2 class="m-0 type-title text-tx" id="roster-needs">
            Needs you <span class="num text-tx-2">{fleet.needs.length}</span>
          </h2>
          <RowList>
            {#each fleet.needs as need (need.key)}
              <HomeRow
                age={need.wait}
                doing={need.review ? need.want : ""}
                held={need.stale}
                href={hrefOf(need)}
                state="needs"
                title={need.title}
                where="{need.project} · {need.machine}"
              >
                {#snippet below()}
                  <!-- Decided here, as on every shape of Home. -->
                  <NeedDecide
                    {need}
                    onsettled={(verdict) => onanswer(need.key, verdict)}
                  />
                {/snippet}
              </HomeRow>
            {/each}
          </RowList>
        </section>
      {:else}
        <h2 class="m-0 type-title text-tx">Nothing needs you</h2>
      {/if}
      {#if !wide}
        <!-- On a desk the rail's foot already holds the limits. -->
        <UsageMeter variant="home" />
      {/if}
    </div>

    <div
      class={[
        "grid gap-space-6 pb-space-6",
        wide && "grid-cols-fit-80 items-start",
      ]}
      data-slot="machines"
    >
      {#each byMachine as { machine, sessions } (machine.id)}
        <section
          aria-labelledby="machine-{machine.id}"
          class="flex min-w-0 flex-col gap-space-2"
        >
          <!-- The machine heads its own rows on their grid: its mark in
               the lead column, its name on the words' edge. -->
          <RowList>
            <Row as="div">
              {#snippet lead()}
                {#if machine.online}
                  <OsMark class="size-icon-md text-tx-2" os={machine.os} />
                {:else}
                  <LiveDot size="lg" status="away" />
                {/if}
              {/snippet}
              <h2
                class="m-0 flex min-w-0 items-baseline gap-space-2 type-label text-tx"
                id="machine-{machine.id}"
              >
                <span
                  class="min-w-0 overflow-x-clip text-ellipsis whitespace-nowrap"
                  >{machine.name}</span
                >
                <span class="flex-none type-meta text-tx-2"
                  >{machine.online
                    ? count(sessions.length)
                    : `away for ${machine.since}`}</span
                >
              </h2>
            </Row>
            {#each sessions as one (one.id)}
              <HomeRow
                age={one.age}
                doing={one.doing}
                held={!machine.online}
                href="/session/{one.id}"
                state={one.state}
                title={one.title}
                where={one.project}
              />
            {/each}
          </RowList>
        </section>
      {/each}
    </div>
  </div>

  {#if !wide}
    <div
      data-slot="dock"
      class="sticky bottom-0 mt-auto -mx-space-4 bg-(image:--dock-fade) px-space-4 pt-space-3 pb-(--dock-foot)"
      data-safe-bottom
      style:--dock-fade={"linear-gradient(transparent, var(--color-bg-2) var(--spacing-space-4))"}
      style:--dock-foot="calc(var(--spacing-space-3) + var(--safe-bottom))"
    >
      <Button
        class="w-full"
        onclick={onstart}
        size="lg"
        variant={fleet.needs.length > 0 ? "neutral" : "primary"}
      >
        <IconPlus />
        <span>Start session</span>
      </Button>
    </div>
  {/if}
</section>
