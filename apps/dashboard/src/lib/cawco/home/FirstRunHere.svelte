<script lang="ts">
  /**
   * The first-run row where the fleet board draws it (the detail area on a
   * desk, the home page on a phone), from the hub's facts (first-run.svelte.ts):
   * it stands while no person has a project and goes with the first one.
   * Caw's arrival (FirstRun `arrived`) plays the first time the row is seen
   * with the first machine online, whether it joined before the page opened
   * (as the installer has it) or while the row stood, and once on this hub.
   */
  import { untrack } from "svelte";
  import { machineWelcomed, welcomeOwed } from "../stores/first-run.svelte";
  import FirstRun from "./FirstRun.svelte";
  import { firstRunActs, firstRunSteps } from "./first-run.svelte";

  const steps = $derived(firstRunSteps());
  /** The first machine is online and was not welcomed yet. */
  const arriving = $derived(steps?.machine.state === "done" && welcomeOwed());
  let arrived = $state(false);
  $effect(() => {
    if (arriving) {
      untrack(() => {
        arrived = true;
        machineWelcomed();
      });
    }
  });
</script>

{#if steps}
  <FirstRun {arrived} {steps} {...firstRunActs} />
{/if}
