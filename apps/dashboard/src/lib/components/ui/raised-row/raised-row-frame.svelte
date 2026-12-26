<script lang="ts">
  /** The kit's RaisedRow in a frame of its own (its states file's): one that leads to an address and one that acts, each holding its words. */
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import RaisedRow from "./raised-row.svelte";

  let { rows }: { rows: { to?: string; words: string }[] } = $props();
</script>

<Elevated look="panel">
  <div class="flex flex-col gap-inside">
    {#each rows as { to, words } (words)}
      <RaisedRow to={to ?? (() => undefined)}>
        <span class="min-w-0 flex-auto wrap-anywhere">{words}</span>
      </RaisedRow>
    {/each}
  </div>
</Elevated>
