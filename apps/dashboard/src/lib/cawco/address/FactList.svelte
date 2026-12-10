<script lang="ts">
  /**
   * A tray's few drawn facts, each by its mark: a tick, a no, the live dot
   * while it waits, or a quiet mark for a plain fact. `cell` sizes the
   * marks' column.
   */
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconNeutral, IconNotYet, IconSuccess } from "#lib/icons.js";
  import type { Fact } from "./tray.svelte";
  import Words from "./Words.svelte";

  let {
    facts,
    cell,
  }: {
    facts: Fact[];
    cell: "grid size-icon-16 place-items-center" | "w-icon-16";
  } = $props();
</script>

<!-- biome-ignore-start lint/a11y/noRedundantRoles : WebKit drops a list's semantics once its markers are styled away (VoiceOver reads no list). -->
<ul class="m-0 grid list-none gap-space-2 p-0" role="list">
  <!-- biome-ignore-end lint/a11y/noRedundantRoles: the list above -->
  {#each facts as fact (fact.text)}
    <li class="mark-line flex min-w-0 items-start gap-space-2 type-body">
      <span class={["mark-cell", cell]}>
        {#if fact.mark === "yes"}
          <IconSuccess aria-label="Yes" class="size-icon-16 text-success" />
        {:else if fact.mark === "no"}
          <IconNeutral aria-label="No" class="size-icon-16 text-tx-2" />
        {:else if fact.mark === "wait"}
          <LiveDot />
        {:else}
          <IconNotYet class="size-icon-16 text-tx-2" />
        {/if}
      </span>
      <span class="mark-text min-w-0 text-tx"><Words text={fact.text} /></span>
    </li>
  {/each}
</ul>
