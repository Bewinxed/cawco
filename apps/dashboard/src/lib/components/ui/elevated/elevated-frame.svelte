<script lang="ts">
  /**
   * The kit's surfaces (Elevated) in a frame of their own (their states
   * file's): each look holding what the product puts in it, on the page's
   * ground, so its step above that ground reads against it.
   */
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Well } from "#lib/components/ui/well/index.js";
  import Elevated from "./elevated.svelte";

  const primary = claimPrimary();

  let {
    look = "panel",
  }: {
    /** The surface it shows: a card, a form inside it, a card of rows, a pressed card, a Preview's frame, a float, a sheet, a note, a run of parts, a card on a panel joined to it. */
    look?:
      | "panel"
      | "joined"
      | "inset"
      | "ledger"
      | "press"
      | "preview"
      | "float"
      | "sheet"
      | "note"
      | "run";
  } = $props();

  const RUNS = [
    { name: "Nightly checks", where: "cloud-runner", when: "2 min ago" },
    { name: "Release notes", where: "build-box", when: "14 min ago" },
    { name: "Migrations", where: "build-box", when: "1 h ago" },
  ];
</script>

<div class="flex w-phone max-w-full flex-col gap-items ground-here p-inset">
  {#if look === "panel" || look === "inset"}
    <Elevated class="flex flex-col gap-items" look="panel">
      <p class="m-0 type-label text-tx">Large files</p>
      <p class="m-0 type-body text-tx-2">
        Files over 50 MB in cockpit go to the project's own server.
      </p>
      {#if look === "inset"}
        <Elevated class="flex flex-col gap-items" look="inset">
          <p class="m-0 type-label text-tx">Your large-file server</p>
          <Well look="code">https://lfs.build-box.tailnet/cockpit</Well>
          <div class="flex justify-end gap-items">
            <Button size="sm" variant="neutral">Cancel</Button>
            <Button {primary} size="sm">Save</Button>
          </div>
        </Elevated>
      {/if}
    </Elevated>
  {:else if look === "ledger"}
    <Elevated as="ul" class="m-0 list-none" flush look="panel">
      {#each RUNS as run (run.name)}
        <!-- Its name reads whole: where its row runs out of room, the
             name's where and when go under it together. -->
        <li
          class="flex min-w-0 flex-wrap items-baseline gap-x-items gap-y-inside px-inset py-items not-first:border-t not-first:border-t-ui"
        >
          <span class="min-w-0 flex-auto type-label wrap-break-word text-tx"
            >{run.name}</span
          >
          <span class="flex gap-items type-meta text-tx-2">
            <span>{run.where}</span>
            <span class="tabular-nums">{run.when}</span>
          </span>
        </li>
      {/each}
    </Elevated>
  {:else if look === "press"}
    <Elevated
      as="button"
      class="flex min-h-14 items-center gap-items text-start type-label text-tx"
      look="panel"
      press
      type="button"
    >
      Write the release notes for 0.42
    </Elevated>
  {:else if look === "preview"}
    <Elevated class="flex flex-col gap-inside" look="preview">
      <Well class="aspect-16/10" flush />
      <p class="m-0 ps-items pb-inside type-meta text-tx-2">
        The board at a phone's width
      </p>
    </Elevated>
  {:else if look === "float"}
    <Elevated class="flex w-60 flex-col" look="float">
      {#each ["build-box", "studio-mac", "cloud-runner"] as machine (machine)}
        <span class="rounded-xs px-items py-inside type-label text-tx"
          >{machine}</span
        >
      {/each}
    </Elevated>
  {:else if look === "sheet"}
    <div class="flex h-48 flex-col justify-end">
      <Elevated class="flex flex-col gap-items p-inset" look="sheet">
        <p class="m-0 type-label text-tx">Pin 3 on the Usage page</p>
        <p class="m-0 type-body text-tx-2">
          The limits card's numbers sit too close to its title.
        </p>
      </Elevated>
    </div>
  {:else if look === "joined"}
    <!-- A card standing on a panel's top edge as one shape: the panel open
         and square there (`joins: "above"`), as the composer's pill stands
         under a card grown out of it. -->
    <div class="flex flex-col">
      <Elevated
        class="flex flex-col gap-items rounded-b-none edge-open-bottom"
        look="panel"
      >
        <p class="m-0 type-label text-tx">Run the migration check now?</p>
        <p class="m-0 type-body text-tx-2">
          It copies the production database and runs every pending migration.
        </p>
      </Elevated>
      <Elevated class="type-body text-tx-2" joins="above" look="panel">
        Message the agent…
      </Elevated>
    </div>
  {:else if look === "run"}
    <div>
      {#each ["Make the board's cards one step up", "And the wells one step down", "Keep the chips as they are"] as words, index (words)}
        <Elevated
          class="px-inset py-items type-body"
          data-grouped={index > 0 || undefined}
          data-runs-on={index < 2 || undefined}
          look="run">{words}</Elevated
        >
      {/each}
    </div>
  {:else}
    <div class="flex justify-center">
      <Elevated class="type-body text-tx-2" look="note">
        Catching up on 12 messages…
      </Elevated>
    </div>
  {/if}
</div>
