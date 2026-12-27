<script lang="ts">
  /**
   * A build that kept crashing on a machine, as the person meets it: Caw's
   * panel open from his head in the real Shell, beside what stands in it on a
   * normal day, or (`shows: "machines"`) the machines on Configure › Updates.
   * The words are the product's own, off the machine's state as its agent
   * reports it (update-crash-fixture.ts).
   */
  import ShellScreen from "../fixtures/shell-screen.svelte";
  import { boardStore } from "../stores/board.svelte";
  import UpdateTable from "./UpdateTable.svelte";
  import { updates } from "./updates.svelte";

  let { shows = "panel" }: { shows?: "machines" | "panel" } = $props();
</script>

{#if shows === "machines"}
  {#if updates.policy}
    <UpdateTable machines={boardStore.machines} policy={updates.policy} />
  {/if}
{:else}
  <ShellScreen opens={'[data-glass-opens="caw"]'} />
{/if}
