<script lang="ts" module>
  /** Each direction of the pricing page's hero, by its states file: which layout its stand-in draws. */
  export const HERO_LAYOUT: Record<string, "seat" | "machines" | "free"> = {
    "apps/landing/src/lib/pricing/HeroSeat.stories.ts": "seat",
    "apps/landing/src/lib/pricing/HeroMachines.stories.ts": "machines",
    "apps/landing/src/lib/pricing/HeroFree.stories.ts": "free",
  };
</script>

<script lang="ts">
  /**
   * A direction of caw-landing's pricing hero as its stage draws it,
   * standing in for the live stage page in Home's states fixture (as
   * transcript/DirectionStandIn stands in for the hover grey's): the hero
   * in each layout, drawn with the kit's own parts in the graph's own well
   * (DirectionWell): the price a seat leading over three tiers; the
   * machines leading, the price under them; the free tier leading, the paid
   * tiers a line under it.
   */
  import type { ParkedDirection } from "@cawco/core/parked";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { IconLaptop, IconServer } from "#lib/icons.js";
  import DirectionWell from "../../../cawco/graph/DirectionWell.svelte";

  const primary = claimPrimary();

  let { direction }: { direction: ParkedDirection } = $props();

  const layout = $derived(HERO_LAYOUT[direction.file] ?? "seat");
  const TIERS = [
    { name: "Solo", price: "Free" },
    { name: "Team", price: "$12" },
    { name: "Fleet", price: "$29" },
  ];
  const MACHINES = [
    { name: "obelisk", icon: IconServer },
    { name: "nimbus-build-02", icon: IconServer },
    { name: "studio-mac", icon: IconLaptop },
  ];
</script>

<DirectionWell drawing={{ state: "drawn" }} name={direction.name}>
  <div class="flex flex-col gap-space-3 ground-above p-space-4">
    {#if layout === "seat"}
      <p class="m-0 type-title text-balance text-tx">
        One price a seat, every agent included
      </p>
      <div class="grid grid-cols-3 gap-space-2">
        {#each TIERS as tier (tier.name)}
          <Elevated look="inset">
            <span class="flex flex-col gap-space-1">
              <span class="type-meta text-tx-2">{tier.name}</span>
              <span class="type-label text-tx num">{tier.price}</span>
            </span>
          </Elevated>
        {/each}
      </div>
      <Button label="Start free" size="sm" seat={primary} />
    {:else if layout === "machines"}
      <p class="m-0 type-title text-balance text-tx">
        Your machines, our board
      </p>
      <ul class="m-0 flex list-none flex-col gap-space-1 p-0">
        {#each MACHINES as machine (machine.name)}
          <li class="flex items-center gap-space-2 type-meta text-tx">
            <machine.icon class="size-icon-16 text-tx-2" />{machine.name}
          </li>
        {/each}
      </ul>
      <p class="m-0 type-meta text-tx-2">$12 a seat, every agent included</p>
    {:else}
      <Elevated look="inset">
        <div class="flex flex-col items-start gap-space-2">
          <p class="m-0 type-title text-balance text-tx">
            Free for one machine
          </p>
          <span class="type-meta text-tx-2">Every harness, no card</span>
          <Button label="Start free" size="sm" seat={primary} />
        </div>
      </Elevated>
      <p class="m-0 type-meta text-tx-2">Team and Fleet from $12 a seat</p>
    {/if}
  </div>
</DirectionWell>
