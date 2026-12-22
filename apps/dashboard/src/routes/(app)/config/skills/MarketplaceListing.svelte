<script lang="ts">
  /**
   * What one marketplace offers, as Browse reads it: each plugin's name,
   * version and category over its description, with Install, or Added once
   * the fleet has it; a marketplace that lists nothing says so.
   */
  import type { MarketplacePluginInfo } from "@cawco/core/fleet";
  import { skillsWords as words } from "@cawco/core/words/skills";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  let {
    marketplace,
    plugins,
    installed,
    busy,
    installFailed,
    oninstall,
  }: {
    /** The marketplace's name: a plugin's id is `<plugin>@<marketplace>`. */
    marketplace: string;
    plugins: MarketplacePluginInfo[];
    /** The fleet has the plugin of this id. */
    installed: (id: string) => boolean;
    /** Ids whose install is out. */
    busy: Record<string, boolean>;
    /** Why an id's last install failed. */
    installFailed: Record<string, string>;
    oninstall: (plugin: MarketplacePluginInfo) => void;
  } = $props();
</script>

{#if plugins.length === 0}
  <p data-slot="note" class="type-meta max-w-measure text-tx-2">
    {words.listsNothing}
  </p>
{:else}
  <ul data-slot="listing" class="flex flex-col">
    {#each plugins as plugin, row (row)}
      {const id = $derived(`${plugin.name}@${marketplace}`)}
      <li
        class="flex flex-wrap items-center gap-items py-items not-first:border-t not-first:border-t-ui"
        data-bones-row
      >
        <span
          data-slot="text"
          class="flex min-w-0 shrink grow basis-60 flex-col gap-inside"
        >
          <span class="flex flex-wrap items-baseline gap-items">
            <span class="type-label text-tx">{plugin.name}</span>
            {#if plugin.version}
              <span data-slot="note" class="type-meta max-w-measure text-tx-2"
                >{plugin.version}</span
              >
            {/if}
            {#if plugin.category}
              <span data-slot="note" class="type-meta max-w-measure text-tx-2"
                >{plugin.category}</span
              >
            {/if}
          </span>
          {#if plugin.description}
            <span data-slot="note" class="type-meta max-w-measure text-tx-2"
              >{plugin.description}</span
            >
          {/if}
        </span>
        {#if installed(id)}
          <span data-slot="note" class="type-meta max-w-measure text-tx-2"
            >{words.added}</span
          >
        {:else}
          <Button
            failed={id in installFailed}
            label={words.install}
            onclick={() => oninstall(plugin)}
            pending={busy[id] === true}
            pendingLabel={words.adding}
            size="sm"
            variant="neutral"
          />
        {/if}
        <RowFault reason={installFailed[id]} />
      </li>
    {/each}
  </ul>
{/if}
