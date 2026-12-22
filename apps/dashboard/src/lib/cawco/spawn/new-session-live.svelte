<script lang="ts">
  /**
   * The New Session form on its fleet (fixtures/new-session-fleet.ts), opened
   * as the Shell opens it from the rail's Start session: the real popover on
   * a desk, the bottom sheet on a phone, its stores kept in the tab as the
   * app keeps them, so a reload opens it again as it was. `scenario` says
   * what it opens on.
   */
  import { detach } from "@cawco/core/detach";
  import { onMount } from "svelte";
  import {
    continueInNewSession,
    continuing,
    startContinue,
  } from "../continue.svelte";
  import { standHub } from "../hub/hub-fixture";
  import { idOf } from "../sidebar-fixture";
  import {
    BUILD,
    COCKPIT,
    newSessionHub,
    seedNewSession,
  } from "./fixtures/new-session-fleet";
  import NewSessionPopover from "./NewSessionPopover.svelte";
  import { newSession, spawning, startNewSession } from "./new-session.svelte";
  import type { SpawnPrefill } from "./ns-types";
  import { startParked } from "./parked.svelte";

  let { scenario }: { scenario: string } = $props();
  seedNewSession();
  let ready = $state(false);
  let anchor = $state<HTMLElement>();

  const prefills: Record<string, SpawnPrefill | undefined> = {
    new: undefined,
    project: { projectId: COCKPIT },
    folder: { machineId: BUILD, cwd: "/srv/missing" },
    fork: {
      machineId: BUILD,
      cwd: "/srv/cockpit",
      spinOff: true,
      fork: {
        machineId: BUILD,
        cwd: "/srv/cockpit",
        harness: "claude",
        sessionId: "sess-fork",
      },
    },
  };
  function open(): void {
    if (scenario === "continue") {
      continueInNewSession({
        instanceId: idOf(1),
        machineId: BUILD,
        cwd: "/srv/cockpit",
        harness: "claude",
        title: "Move the sidebar onto the kit's row grid and glyphs",
      });
      return;
    }
    newSession(prefills[scenario], anchor ?? null);
  }
  onMount(() => {
    const stops = [startNewSession(), startContinue(), startParked()];
    detach(
      standHub(newSessionHub).then(() => {
        ready = true;
        if (!(spawning.open || continuing.source)) {
          open();
        }
      }),
      "standHub"
    );
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  });
</script>

<div class="p-inset">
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
    continueFrom={continuing.source ?? undefined}
    onclose={() => {
      spawning.open = false;
      spawning.anchor = null;
      spawning.shown = null;
      continuing.source = null;
    }}
    onexitcontinue={() => {
      spawning.open = true;
      continuing.source = null;
    }}
    open={spawning.open || continuing.source !== null}
    prefill={continuing.source ? undefined : spawning.prefill}
  />
{/if}
