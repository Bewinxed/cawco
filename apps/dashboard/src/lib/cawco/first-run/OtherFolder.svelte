<script lang="ts" module>
  /** The card's id, which the focus goes back to as its sheet closes. */
  export const CARD = "first-run-folder";
</script>

<script lang="ts">
  /**
   * The last folder card: any other folder, or a repository cloned for the
   * work, picked in New Session's own Location (other-folder.svelte.ts). On
   * a desk its popover hangs from the card; on a phone the card opens its
   * sheet (FolderSheet).
   */
  import { repoPath } from "@cawco/core/protocol";
  import { firstRunWords } from "@cawco/core/words/onboarding";
  import { iconCardVariants } from "#lib/components/ui/icon-card/index.js";
  import { IconFolderGit, IconFolderOpen } from "#lib/icons.js";
  import LocationSection from "../spawn/LocationSection.svelte";
  import NsPopover from "../spawn/NsPopover.svelte";
  import CardRows from "./CardRows.svelte";
  import { underHome } from "./found";
  import type { Onboarding } from "./onboarding-flow.svelte";
  import type { OtherFolder } from "./other-folder.svelte";

  let { flow, other }: { flow: Onboarding; other: OtherFolder } = $props();

  const words = firstRunWords.folders;
  const { cloning, home } = $derived(flow);
  const card = iconCardVariants({
    class:
      "w-folder-card row-span-full grid min-w-0 grid-rows-subgrid gap-items motion-safe:animate-ns-sec",
  });
</script>

{#snippet face()}
  <span class="flex w-full min-w-0 items-center gap-items">
    {#if cloning}
      <IconFolderGit
        aria-hidden="true"
        class="size-icon-20 flex-none text-label-orange"
      />
    {:else}
      <IconFolderOpen
        aria-hidden="true"
        class="size-icon-20 flex-none text-tx-2"
      />
    {/if}
    <span class="min-w-0 flex-1 truncate type-label"
      >{cloning ? repoPath(cloning) : words.other}</span
    >
  </span>
  <CardRows />
  <span class="col-start-1 row-start-2 -row-end-1 text-pretty text-tx-2"
    >{cloning
      ? words.clonedInto(underHome(flow.draft.cwd, home))
      : words.otherLine}</span
  >
{/snippet}

{#if other.sheet}
  <button
    type="button"
    aria-haspopup="dialog"
    aria-label={words.other}
    class={["hitbox pointer-coarse:hitbox:touch-area select-none", card]}
    data-chosen={cloning ? true : undefined}
    id={CARD}
    onclick={() => other.show()}
  >
    {@render face()}
  </button>
{:else}
  <NsPopover
    gap={2}
    id={CARD}
    label={words.other}
    onchange={(open) => (open ? other.show() : other.leave())}
    open={other.open}
    tall
    trigger={face}
    triggerClass={card}
    triggerData={cloning ? { "data-chosen": true } : {}}
    width="calc(var(--spacing) * 100)"
  >
    <LocationSection
      {...other.location}
      oncommit={() => other.take()}
      shown={other.open}
    />
  </NsPopover>
{/if}
