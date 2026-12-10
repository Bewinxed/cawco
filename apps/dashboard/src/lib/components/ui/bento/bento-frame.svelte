<script lang="ts">
  /**
   * The kit's Bento in a frame of its own (its states file's): cards of
   * mixed heights in their order, a short one beside a long one, and one
   * that shows two pictures side by side (`data-wide`), spanning two lanes
   * where the frame holds two.
   */
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { Well } from "#lib/components/ui/well/index.js";
  import Bento from "./bento.svelte";

  let {
    wide = true,
  }: {
    /** A card that shows two pictures side by side stands among them. */
    wide?: boolean;
  } = $props();

  const CARDS = [
    {
      title: "Run the migration check against a copy of the hub's database",
      body: "The check refuses nightly, which carries a migration main lacks.",
    },
    {
      title: "Which payment paths should the regression tests cover?",
      body: "The fix for the 404 after payment is in. Each path you pick gets a test that would have caught it: card checkout through Stripe's test mode, invoices for business accounts, and the gift-card balance page that shares the same redirect.",
    },
    {
      title: "Review the release notes for 0.42",
      body: "Twelve changes, three of them to how the daemon updates.",
    },
    {
      title: "Allow writing to ~/.config/cawco/hub.toml",
      body: "The relay's port moved to 4455 after the router update; the hub needs the new one to reach phones away from home. Nothing else in the file changes.",
    },
    {
      title: "Merge the sidebar's flat tree",
      body: "Its rows lose their indent lines.",
    },
  ];
</script>

<div class="w-desk max-w-full ground-here p-space-4">
  <Bento>
    {#each CARDS as card, at (card.title)}
      {#if wide && at === 1}
        <Elevated
          class="flex min-w-0 flex-col gap-space-3"
          data-wide
          look="panel"
        >
          <p class="m-0 type-label text-tx">
            Which ending should the launch film keep?
          </p>
          <div class="grid grid-cols-2 gap-space-3">
            <Well class="aspect-16/10" flush />
            <Well class="aspect-16/10" flush />
          </div>
        </Elevated>
      {/if}
      <Elevated class="flex min-w-0 flex-col gap-space-2" look="panel">
        <p class="m-0 type-label text-tx">{card.title}</p>
        <p class="m-0 type-body text-tx-2">{card.body}</p>
      </Elevated>
    {/each}
  </Bento>
</div>
