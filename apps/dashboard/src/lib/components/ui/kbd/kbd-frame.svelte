<script lang="ts">
  /**
   * The kit's Kbd in a frame of its own (its states file's): the keys a
   * hint names, one cap each; with `button`, the keys a primary button
   * wears after its label, as a decision page's Send does.
   */
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import Kbd from "./kbd.svelte";
  import KbdGroup from "./kbd-group.svelte";

  const primary = claimPrimary();

  let {
    keys,
    button,
  }: {
    /** Each key, as it is drawn. */
    keys: string[];
    /** The label of the primary button the keys stand in, if any. */
    button?: string;
  } = $props();
</script>

{#if button}
  <Button seat={primary}
    >{button}<KbdGroup aria-hidden="true" data-box
      >{#each keys as key (key)}<Kbd name={key} />{/each}</KbdGroup
    ></Button
  >
{:else}
  <span class="inline-flex items-center gap-space-1">
    {#each keys as key (key)}
      <Kbd name={key} />
    {/each}
  </span>
{/if}
