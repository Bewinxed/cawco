<script lang="ts">
  /**
   * The New Session form on its fleet (fixtures/new-session-fleet.ts), opened
   * as the Shell opens it from the rail's Start session (the real popover on
   * a desk, the bottom sheet on a phone).
   * Its states file seeds the fleet and stands the hub before it mounts.
   * Each mount opens it afresh on `scenario`: nothing the tab kept from
   * another frame, and no machine remembered from an earlier start.
   * `again` starts it over.
   */
  import { onMount } from "svelte";
  import { unstore } from "#lib/platform/storage.js";
  import { BUILD, COCKPIT } from "./fixtures/new-session-fleet";
  import NewSessionPopover from "./NewSessionPopover.svelte";
  import {
    FORM_KEY,
    newSession,
    spawning,
    startNewSession,
  } from "./new-session.svelte";
  import type { SpawnPrefill } from "./ns-types";
  import { startParked } from "./parked.svelte";

  let {
    scenario,
    again = 0,
  }: {
    scenario: "new" | "machine" | "project" | "spin-off";
    again?: number;
  } = $props();
  // Every story on the graph's page shares the tab's storage, where each
  // form keeps its picks as they change (NewSessionForm `FORM_KEY`) and
  // reads them once, as it mounts: `open` lets go of them first.
  let ready = $state(false);
  let anchor = $state<HTMLElement>();

  const prefills: Record<typeof scenario, SpawnPrefill | undefined> = {
    new: undefined,
    machine: { machineId: BUILD },
    project: { projectId: COCKPIT },
    "spin-off": { projectId: COCKPIT, spinOff: true },
  };
  function open(): void {
    unstore("local", "cawco-spawn-machine");
    unstore("session", FORM_KEY);
    spawning.shown = null;
    newSession(prefills[scenario], anchor ?? null);
  }
  onMount(() => {
    const stops = [startNewSession(), startParked()];
    ready = true;
    open();
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  });
  // The replay: the form closes and opens afresh.
  let played = 0;
  $effect(() => {
    if (again !== played && ready) {
      played = again;
      spawning.open = false;
      open();
    }
  });
</script>

<!-- The window the form opens in, whole: its states file crops each frame
     to it, so the form's popovers and tooltips are drawn where they land,
     placed against this window as the product places them. A crop to a part
     of the form never stands still: the cut moves this window so the part
     meets the frame's corner, the form's popover hangs from the trigger in
     it but is held inside the screen, so each cut moved the part again,
     until its trigger was off the screen and the popover hid. -->
<div class="h-220 w-screen p-inset" data-form-window>
  <button
    bind:this={anchor}
    class="rounded-sm bg-ui px-inset py-items"
    data-start-session
    onclick={open}
    type="button"
  >
    Start session
  </button>
</div>
{#if ready}
  <NewSessionPopover
    anchor={spawning.anchor}
    onclose={() => {
      spawning.open = false;
      spawning.anchor = null;
      spawning.shown = null;
    }}
    open={spawning.open}
    prefill={spawning.prefill}
  />
{/if}
