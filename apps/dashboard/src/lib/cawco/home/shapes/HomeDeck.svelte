<script lang="ts">
  /**
   * Home, shape B: one thing at a time, at the thumb (tsk-652). What needs
   * you is a deck docked at the foot of the phone, where the thumb already
   * is: the longest-waiting thing whole, a permission as the composer's
   * own card (Prompt: who asks, what will run, Deny and Approve), anything
   * else with its Open, and a pager through the rest ("1 of 4"). Above it
   * every session stands in one flat list, newest first, a session that
   * waits on you marked in its own place, and the fleet with its limits at
   * the list's foot. With nothing waiting the deck gives its place to Start
   * session. On a desk the deck heads the detail area beside the rail, and
   * what is running and the fleet stand under it.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { RowList } from "#lib/components/ui/row/index.js";
  import { IconChevronLeft, IconChevronRight, IconPlus } from "#lib/icons.js";
  import Prompt from "../../transcript/Prompt.svelte";
  import FleetLine from "./FleetLine.svelte";
  import HomeRow from "./HomeRow.svelte";
  import type { ShapeFleet, ShapeNeed, ShapeVerdict } from "./home-shape";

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

  /** The need in front, by its key; the first while it stands. */
  let front = $state<string | null>(null);
  const at = $derived(
    Math.max(
      0,
      fleet.needs.findIndex((need) => need.key === front)
    )
  );
  const shown = $derived<ShapeNeed | undefined>(fleet.needs[at]);
  const step = (by: number): void => {
    const next = fleet.needs[(at + by + fleet.needs.length) % fleet.needs.length];
    front = next?.key ?? null;
  };

  const hrefOf = (need: ShapeNeed): string =>
    need.sessionId ? `/session/${need.sessionId}` : "/project/p-cockpit";
  const OPEN: Record<ShapeNeed["kind"], string> = {
    permission: "Open session",
    question: "Answer",
    pick: "Open the page",
    review: "Review",
  };

  const listed = $derived(
    wide
      ? fleet.sessions.filter(
          (one) => one.state === "working" || one.state === "thinking"
        )
      : fleet.sessions
  );
</script>

{#snippet deck(need: ShapeNeed)}
  <Elevated
    aria-label="Needs you"
    as="section"
    class="flex flex-col gap-space-3 p-space-4"
    data-slot="deck"
    look={wide ? "panel" : "float"}
  >
    <header class="flex items-center gap-space-2">
      <h2 class="m-0 min-w-0 flex-auto type-label text-tx">
        Needs you
        <span class="num text-tx-2"
          >{fleet.needs.length > 1
            ? `${at + 1} of ${fleet.needs.length}`
            : ""}</span
        >
      </h2>
      {#if fleet.needs.length > 1}
        <Button
          aria-label="Previous"
          onclick={() => step(-1)}
          size="sm"
          variant="ghost"
        >
          <IconChevronLeft />
        </Button>
        <Button
          aria-label="Next"
          onclick={() => step(1)}
          size="sm"
          variant="ghost"
        >
          <IconChevronRight />
        </Button>
      {/if}
    </header>
    <div class="flex flex-col gap-space-1">
      <p class="m-0 truncate type-label text-tx">{need.title}</p>
      <p class="m-0 type-meta text-tx-2">
        {need.project} · {need.machine} · waiting {need.wait}
      </p>
    </div>
    {#key need.key}
      {#if need.kind === "permission" && need.request}
        <Prompt
          asker={need.title}
          onanswer={(result) => {
            onanswer(need.key, result.behavior === "allow" ? "approve" : "deny");
            return null;
          }}
          request={need.request}
          seated="thread"
          shown
        />
      {:else}
        <p class="m-0 type-body text-tx">{need.want}</p>
        <Button class="self-start" href={hrefOf(need)} variant="primary">
          {OPEN[need.kind]}
        </Button>
      {/if}
    {/key}
  </Elevated>
{/snippet}

<section
  aria-label="Home"
  class={[
    "flex min-h-full min-w-0 flex-auto flex-col bg-bg-2",
    wide ? "px-space-6 pt-page-top pb-space-8" : "px-space-4 pt-space-4",
  ]}
  data-shape="deck"
>
  <div class="flex w-full max-w-measure flex-col gap-space-6">
    {#if wide && shown}
      {@render deck(shown)}
    {/if}

    <section aria-labelledby="deck-sessions" class="flex flex-col gap-space-2">
      <h2 class="m-0 type-label text-tx" id="deck-sessions">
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

    <section aria-labelledby="deck-fleet" class="flex flex-col gap-space-2 pb-space-6">
      <h2 class="m-0 type-label text-tx" id="deck-fleet">Fleet</h2>
      <!-- On a desk the rail's foot already holds the limits. -->
      <FleetLine limits={!wide} machines={fleet.machines} />
    </section>
  </div>

  {#if !wide}
    <!-- The thumb's place: the deck while anything waits, Start session
         once nothing does. -->
    <div
      data-slot="dock"
      class="sticky bottom-0 mt-auto -mx-space-4 bg-(image:--dock-fade) px-space-3 pt-space-3 pb-(--dock-foot)"
      data-safe-bottom
      style:--dock-fade={"linear-gradient(transparent, var(--color-bg-2) var(--spacing-space-4))"}
      style:--dock-foot="calc(var(--spacing-space-3) + var(--safe-bottom))"
    >
      {#if shown}
        {@render deck(shown)}
      {:else}
        <Button class="w-full" onclick={onstart} size="lg" variant="primary">
          <IconPlus />
          <span>Start session</span>
        </Button>
      {/if}
    </div>
  {/if}
</section>
