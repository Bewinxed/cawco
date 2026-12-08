<script lang="ts" module>
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();
</script>

<script lang="ts">
  /**
   * A session's card on the parts page: the real card (SessionCard), as the
   * rail's hover panel holds it (HoverPanel's float surface and its pad),
   * for a session in each state the fleet has: working, idle, on a machine
   * that is away, needing me, and failed. Each card reads its session from
   * the fleet's stores: its title, its mark, its live tail, and the
   * question it waits on or why it failed.
   */
  import SessionCard from "#lib/cawco/SessionCard.svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { SESSIONS } from "./fleet";
  import PartFrame from "./PartFrame.svelte";

  const CARDS = [
    { id: SESSIONS.working, key: "working", label: "Working" },
    { id: SESSIONS.idle, key: "idle", label: "Idle" },
    { id: SESSIONS.away, key: "away", label: "On a machine that is away" },
    { id: SESSIONS.asking, key: "asking", label: "Needs me" },
    { id: SESSIONS.failed, key: "failed", label: "Failed" },
  ];
</script>

<PartFrame>
  <div
    class="flex flex-wrap items-start gap-space-4 max-phone:ps-space-4 max-phone:pe-space-4"
  >
    {#each CARDS as card (card.id)}
      <figure
        class="flex max-w-full min-w-0 flex-col items-start gap-space-2"
        data-sample={card.key}
      >
        <Elevated class="w-max max-w-full" flush look="float">
          <!-- The panel's cell, its pad round the card (HoverPanel). -->
          <div class="p-space-3"><SessionCard id={card.id} /></div>
        </Elevated>
        <figcaption class="text-tx-2 type-meta">{card.label}</figcaption>
      </figure>
    {/each}
  </div>
</PartFrame>
