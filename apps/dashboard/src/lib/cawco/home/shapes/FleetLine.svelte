<script lang="ts">
  /**
   * The fleet in one reading (JOURNEY.md §1, the roster): every machine
   * online is one quiet line; a machine that is away is named on its own
   * line with how long, so nobody counts rows to learn it. Under it, the
   * accounts' limits as the usage strip draws them (UsageMeter), since
   * whether the fleet can keep running is the same question.
   */
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Row, RowList } from "#lib/components/ui/row/index.js";
  import UsageMeter from "../../UsageMeter.svelte";
  import type { ShapeMachine } from "./home-shape";

  let {
    machines,
    limits = true,
  }: {
    machines: ShapeMachine[];
    /** The usage strip under the machines. */
    limits?: boolean;
  } = $props();

  const online = $derived(machines.filter((one) => one.online));
  const away = $derived(machines.filter((one) => !one.online));
  const onlineLine = $derived(
    online.length === machines.length
      ? `All ${machines.length} machines online`
      : online.map((one) => one.name).join(" and ") + " online"
  );
</script>

<div class="flex flex-col gap-space-3" data-slot="fleet">
  <RowList>
    {#each away as one (one.id)}
      <Row>
        {#snippet lead()}
          <LiveDot size="lg" status="away" />
        {/snippet}
        <span class="block truncate type-label text-tx"
          >{one.name} is away</span
        >
        <span class="type-body text-tx-2"
          >Its sessions hold their place until it answers again.</span
        >
        {#snippet trail()}
          <span class="type-meta num text-tx-2">{one.since}</span>
        {/snippet}
      </Row>
    {/each}
    <!-- Machines that are fine carry no mark. -->
    <Row>
      <span class="block truncate type-body text-tx-2">{onlineLine}</span>
    </Row>
  </RowList>
  {#if limits}
    <UsageMeter variant="home" />
  {/if}
</div>
