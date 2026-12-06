<script lang="ts">
  /**
   * Home, shape A: the queue first (tsk-652). What needs you leads as its
   * own list, longest-waiting first, and every item in it is decided where
   * it stands (his answer to the pitch, ask_6be83f1f): a permission or a
   * question by the composer's own card (Prompt), a decision page's card by
   * the composer's parked card (ParkedPrompt), a task in review by Send
   * back and Approve. A row opens its session only for context. Under it the
   * fleet in one reading with the accounts' limits, then every session in
   * one flat list, newest first, each row its name and one plain sentence
   * of what it is doing. The phone's thumb has Start session at the foot,
   * quiet while anything waits on you, so the screen's weight stays on
   * the queue. On a desk the rail beside it already lists the sessions, so
   * the detail area holds the queue, what is running now and the fleet.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import { IconPlus } from "#lib/icons.js";
  import FleetLine from "./FleetLine.svelte";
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
    /** A desk's detail area, beside the rail. */
    wide?: boolean;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    onstart: () => void;
  } = $props();

  const hrefOf = (need: ShapeNeed): string =>
    need.sessionId ? `/session/${need.sessionId}` : "/project/p-cockpit";
  /** On a desk only what runs: the rail holds every session. */
  const listed = $derived(
    wide
      ? fleet.sessions.filter(
          (one) => one.state === "working" || one.state === "thinking"
        )
      : fleet.sessions.filter((one) => one.state !== "needs")
  );
  const working = $derived(
    fleet.sessions.filter(
      (one) => one.state === "working" || one.state === "thinking"
    ).length
  );
</script>

<section
  aria-label="Home"
  class={[
    "flex min-h-full min-w-0 flex-auto flex-col bg-bg-2",
    wide ? "px-space-6 pt-page-top pb-space-8" : "px-space-4 pt-space-4",
  ]}
  data-shape="queue"
>
  <div class="flex w-full max-w-measure flex-col gap-space-6">
    <section aria-labelledby="needs-head" class="flex flex-col gap-space-2">
      {#if fleet.needs.length > 0}
        <h2 class="m-0 type-title text-tx" id="needs-head">
          Needs you <span class="num text-tx-2">{fleet.needs.length}</span>
        </h2>
        <RowList>
          {#each fleet.needs as need (need.key)}
            <!-- One anatomy: who asks, where, how long, then what decides
                 it, the product's own part for that kind. The row opens
                 the session for context only. -->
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
                <NeedDecide
                  {need}
                  onsettled={(verdict) => onanswer(need.key, verdict)}
                />
              {/snippet}
            </HomeRow>
          {/each}
        </RowList>
      {:else}
        <h2 class="m-0 type-title text-tx" id="needs-head">
          Nothing needs you
        </h2>
        <p class="m-0 type-body text-tx-2">
          {working === 1 ? "1 session is" : `${working} sessions are`} working.
        </p>
      {/if}
    </section>

    <section aria-labelledby="fleet-head" class="flex flex-col gap-space-2">
      <h2 class="m-0 type-label text-tx" id="fleet-head">Fleet</h2>
      <!-- On a desk the rail's foot already holds the limits. -->
      <FleetLine limits={!wide} machines={fleet.machines} />
    </section>

    {#if listed.length > 0}
      <section
        aria-labelledby="sessions-head"
        class="flex flex-col gap-space-2 pb-space-6"
      >
        <h2 class="m-0 type-label text-tx" id="sessions-head">
          {wide ? "Working now" : "Sessions"}
        </h2>
        <RowList>
          {#each listed as one (one.id)}
            <HomeRow
              age={one.age}
              doing={one.doing}
              held={one.state === "away"}
              href="/session/{one.id}"
              state={one.state}
              title={one.title}
              where="{one.project} · {one.machine}"
            />
          {/each}
        </RowList>
      </section>
    {/if}
  </div>

  {#if !wide}
    <!-- The phone's thumb reaches the foot. While anything waits on you the
         act this screen is for is answering it, so Start session stays
         quiet until the queue is empty. -->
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
