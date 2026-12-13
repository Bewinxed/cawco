<script lang="ts">
  /**
   * The New Session form on its fleet (fixtures/new-session-fleet.ts), opened
   * as the Shell opens it from the rail's Start session (the real popover on
   * a desk, the bottom sheet on a phone), with its composer chips in `look`.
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
    newSession,
    type SpawnPrefill,
    spawning,
    startNewSession,
  } from "./new-session.svelte";
  import { startParked } from "./parked.svelte";

  let {
    look,
    scenario,
    again = 0,
  }: {
    look: "address" | "split";
    scenario: "new" | "machine" | "project" | "spin-off";
    again?: number;
  } = $props();
  // Every story on the graph's page shares the tab's storage, where each
  // form keeps its picks as they change (NewSessionForm `FORM_KEY`): one
  // frame's pressed No memory was read by the next frame to open on the
  // same project. Each frame opens afresh, so the kept picks read as none.
  const FORM_KEY = "cawco:new-session-form";
  const shared = globalThis as { __freshForms?: true };
  if (!shared.__freshForms) {
    shared.__freshForms = true;
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function getItem(key: string) {
      return key === FORM_KEY ? null : read.call(this, key);
    };
  }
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
     placed against this window as the product places them. -->
<div class="h-220 w-screen p-space-4" data-form-window>
  <button
    bind:this={anchor}
    class="rounded-sm bg-ui px-space-3 py-space-2"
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
    {look}
    onclose={() => {
      spawning.open = false;
      spawning.anchor = null;
      spawning.shown = null;
    }}
    open={spawning.open}
    prefill={spawning.prefill}
  />
{/if}
