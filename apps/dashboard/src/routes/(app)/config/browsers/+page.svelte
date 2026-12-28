<script lang="ts">
  /**
   * Browsers: the browser agents use, on or off (AgentBrowser); the
   * sign-ins the person gave one agent alone or every project
   * (BrowserSignIns), once the hub has said them; whether this browser can
   * use the passkeys on its computer (PasskeysHere); then the fleet's stream relay, the TURN server a browser's take-over
   * reaches a screen through on any network (hub stream-relay.ts), brought
   * up by its guided journey (hub relay-journey.ts). Before anyone set it
   * up, the lead and Set up; then the journey's card, every step ticking by
   * itself; once the relay has gone live, its summary (machine, name, state,
   * each port's answer, the certificate's end, who proved it from outside),
   * with Check the stream relay again, Add a name while none stands, and
   * Stop and Remove the stream relay asked in place. The card is the one
   * Caw's Needs you draws, from the same journey, live (stores/relay.svelte.ts
   * `relayJourney`).
   */
  import { BROWSER_TOOL } from "@cawco/core/browser-tool";
  import { detach } from "@cawco/core/detach";
  import type { PasskeyConnected } from "@cawco/core/passkey-extension";
  import type { RelayJourneyView } from "@cawco/core/stream-relay";
  import { onMount } from "svelte";

  import AgentBrowser from "#lib/cawco/config/AgentBrowser.svelte";
  import BrowserSignIns from "#lib/cawco/config/BrowserSignIns.svelte";
  import PasskeysHere from "#lib/cawco/config/PasskeysHere.svelte";
  import SectionFrame from "#lib/cawco/config/SectionFrame.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import { configStore, upsert } from "#lib/cawco/config/store.svelte.js";
  import {
    addExtension,
    canAskHere,
    extensionHere,
  } from "#lib/cawco/preview/passkey-here.svelte.js";
  import { orderMachines } from "#lib/cawco/rail.svelte.js";
  import RelayJourney from "#lib/cawco/relay/RelayJourney.svelte";
  import {
    actOnRelayCard,
    proveOnStart,
    stepsHere,
  } from "#lib/cawco/relay/relay.svelte.js";
  import { boardStore } from "#lib/cawco/stores/board.svelte.js";
  import {
    browsersStore,
    signAgentsOut,
  } from "#lib/cawco/stores/browsers.svelte.js";
  import {
    readRelayJourney,
    relayStore,
  } from "#lib/cawco/stores/relay.svelte.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  const section = sectionOf("browsers");
  const store = configStore();
  const fleet = $derived(store.fleet.value);
  /** A hub sentence that already tells the person to try again. */
  const SAYS_TRY_AGAIN = /\btry again\b/iu;

  /** The CawCo this browser's extension answers, null without one; undefined until it is known, and where there can be none. */
  let passkeysHere = $state<PasskeyConnected | null>();
  const readPasskeysHere = async () => {
    passkeysHere = await extensionHere();
  };
  let stopLooking = () => {
    /* Nothing is looked for until it is asked for. */
  };
  const addPasskeysHere = () => {
    stopLooking();
    stopLooking = addExtension(() => detach(readPasskeysHere(), "passkeys"));
  };
  onMount(() => {
    if (canAskHere()) {
      detach(readPasskeysHere(), "passkeys");
    }
    return () => stopLooking();
  });

  let problem = $state<string | null>(null);
  onMount(() => {
    readRelayJourney().catch((error: unknown) => {
      // The error formula's fix is said once: the hub's sentence carries it
      // when it already tells the person to try again (the unreachable
      // hub's "…then try again."); otherwise ours does.
      const why = failureWords(error);
      problem = SAYS_TRY_AGAIN.test(why)
        ? `The stream relay couldn't be read. ${why} Nothing was changed.`
        : `The stream relay couldn't be read. ${why} Nothing was changed. Reload the page to try again.`;
    });
  });

  const journey = $derived(relayStore.relayJourney);
  // The start's tick proves the relay from this screen, once.
  $effect(() => proveOnStart(journey));

  /**
   * Which face Settings draws: the summary once the relay has gone live and
   * its start stands (or the person stopped it); the journey while a step
   * before the start stands again (a name added, a start that failed); Set
   * up before anyone set it up.
   */
  const faceOf = (view: RelayJourneyView): "start" | "journey" | "summary" => {
    const start = view.steps.find((step) => step.step === "start");
    if (
      view.summary &&
      (!view.open ||
        start?.state === "done" ||
        view.summary.state === "stopped")
    ) {
      return "summary";
    }
    return view.open ? "journey" : "start";
  };
</script>

<SectionFrame
  problem={journey === undefined ? problem : null}
  ready={journey !== undefined}
  {section}
>
  <div class="flex min-w-0 flex-col gap-sections">
    {#if fleet}
      <AgentBrowser
        machines={orderMachines(boardStore.machines)}
        onsaved={(row) =>
          upsert(fleet.config.mcp, row, ({ name }) => name === row.name)}
        server={fleet.config.mcp.find(({ name }) => name === BROWSER_TOOL)}
      />
    {/if}
    {#if browsersStore.keptSignIns}
      <BrowserSignIns
        onsignout={signAgentsOut}
        signIns={browsersStore.keptSignIns}
      />
    {/if}
    {#if passkeysHere !== undefined}
      <PasskeysHere connected={passkeysHere} onadd={addPasskeysHere} />
    {/if}
    <div class="flex min-w-0 flex-col" data-stream-relay>
      {#if journey}
        <RelayJourney
          candidates={journey.candidates}
          domain={relayStore.relayDomain}
          machine={journey.machine}
          onact={actOnRelayCard}
          steps={stepsHere(journey.steps)}
          summary={journey.summary}
          view={faceOf(journey)}
        />
      {/if}
    </div>
  </div>
</SectionFrame>
