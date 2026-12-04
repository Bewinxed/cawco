<script lang="ts" module>
  import { connectionState } from "#lib/cawco/hub/socket.svelte.js";
  import { seedParts } from "#lib/design-board/parts/fleet.js";

  // The parts' fleet, once a page (fleet.ts), and a hub this page has had:
  // the band speaks of a drop only on a page that once reached the hub.
  seedParts();
  connectionState.status = "connected";

  /** What the conversation's reader meets, as the dial names it. */
  export const TRANSCRIPT_STATES = [
    "Caught up",
    "Opening",
    "Older turns coming",
    "Older turns failed",
    "Hub dropped",
    "Hub updating",
    "Hub back",
    "Machine reconnecting",
    "Machine offline",
    "Read failed",
    "Continued elsewhere",
  ] as const;
  export type TranscriptState = (typeof TRANSCRIPT_STATES)[number];
</script>

<script lang="ts">
  /**
   * A conversation's pane as the app lays it out, live: the connection band
   * under the bar (Shell, HubBand), the real conversation pane (SessionPane:
   * its transcript, its named states) and the group's composer docked over
   * its foot (PaneLeaf), over the parts' fleet (fleet.ts): the session asking
   * "Why does the hub's migration check refuse a nightly branch", its calls,
   * a thought, a delegate's card and a failed turn. `situation` writes what the
   * hub and the machine would have said into the stores the pane reads, so
   * each change of it plays the pane's own move from the state before.
   */
  import { untrack } from "svelte";
  import HubBand from "#lib/cawco/HubBand.svelte";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import { setPaneFleet } from "#lib/cawco/preview/pane-fleet.js";
  import SessionPane from "#lib/cawco/SessionPane.svelte";
  import { sessionsState } from "#lib/cawco/stores/sessions.svelte.js";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import {
    composerBindings,
    composerOf,
  } from "#lib/cawco/workspace/composer-dock.svelte.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { provideHangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { SESSIONS } from "#lib/design-board/parts/fleet.js";
  import { track } from "#lib/platform/track.js";

  let {
    situation = "Caught up",
    again = 0,
  }: {
    /** What the hub, the machine and the reader's scroll have brought the pane to. */
    situation?: TranscriptState;
    /** Counts the presses that open the conversation again from its start. */
    again?: number;
  } = $props();

  setPaneFleet(fleetPane);
  provideMarkdownFleet(() => liveMarkdown);
  const uid = $props.id();
  const layer = provideHangLayer(uid);
  standOnPane();

  /** A conversation the hub has not answered for yet: its history is on its way. */
  const OPENING = "0f1e2d3c-0000-4000-8000-00000000f00d";
  const ID = $derived(situation === "Opening" ? OPENING : SESSIONS.asking);
  const lent = $derived(composerBindings.get(ID));
  const MACHINE = "m-build-box";

  let root = $state<HTMLElement>();

  /** The reader scrolled to the conversation's first rows, where the turns before them come in. */
  function scrollToStart(): () => void {
    let frame = 0;
    const reach = () => {
      const scroller = root?.querySelector<HTMLElement>('[data-slot="tr"]');
      // Once the list is drawn where it landed, as a reader's scroll comes.
      if (scroller?.querySelector('[data-slot="listing"][data-shown]')) {
        scroller.scrollTo({ top: 0 });
        return;
      }
      frame = requestAnimationFrame(reach);
    };
    frame = requestAnimationFrame(reach);
    return () => cancelAnimationFrame(frame);
  }

  $effect(() => {
    const now = situation;
    track(again);
    const held = sessionsState.sessions[SESSIONS.asking];
    const timers: ReturnType<typeof setTimeout>[] = [];
    let unscroll = (): void => undefined;
    untrack(() => {
      if (!held) {
        return;
      }
      const at = Date.now();
      switch (now) {
        case "Older turns coming":
          held.cursor = "parts-older-page";
          unscroll = scrollToStart();
          break;
        case "Older turns failed":
          held.cursor = "parts-older-page";
          held.olderFault = {
            reason: "failed",
            message: "The hub took too long to answer",
          };
          unscroll = scrollToStart();
          break;
        case "Hub dropped":
          connectionState.status = "disconnected";
          connectionState.failed = true;
          connectionState.retryAt = at + 9000;
          break;
        case "Hub updating":
          connectionState.status = "disconnected";
          connectionState.restart = {
            until: at + 90_000,
            version: "2026.12.04-nightly",
          };
          break;
        case "Hub back":
          // The update's restart, then the hub answering again.
          connectionState.status = "disconnected";
          connectionState.restart = {
            until: at + 90_000,
            version: "2026.12.04-nightly",
          };
          timers.push(
            setTimeout(() => {
              connectionState.restart = null;
              connectionState.status = "connected";
            }, 1500)
          );
          break;
        case "Machine reconnecting":
          held.behind = {
            reason: "offline",
            machineId: MACHINE,
            message: "build-box is offline",
            reconnectingUntil: at + 120_000,
          };
          break;
        case "Machine offline":
          held.behind = {
            reason: "offline",
            machineId: MACHINE,
            message: "build-box is offline",
          };
          break;
        case "Read failed":
          held.behind = {
            reason: "failed",
            message: "The hub took too long to answer",
          };
          break;
        case "Continued elsewhere":
          held.continuedTo = {
            instanceId: SESSIONS.working,
            title: "Move the sidebar onto the kit's row grid and glyphs",
          };
          break;
        case "Caught up":
        case "Opening":
          break;
      }
    });
    return () => {
      unscroll();
      for (const timer of timers) {
        clearTimeout(timer);
      }
      untrack(() => {
        if (held) {
          held.cursor = null;
          held.olderFault = null;
          held.hydrating = false;
          held.behind = null;
          held.continuedTo = null;
        }
        connectionState.status = "connected";
        connectionState.failed = false;
        connectionState.retryAt = null;
        connectionState.restart = null;
      });
    };
  });
</script>

<div
  bind:this={root}
  class="@container/leaf level-pane flex h-dvh w-dvw min-w-0 flex-col overflow-hidden bg-(--ground)"
>
  <HubBand />
  <div
    class="relative flex min-h-0 min-w-0 flex-auto flex-col overflow-hidden contain-layout"
    data-hang-layer={layer.id}
    data-slot="leaf"
  >
    <div
      class="relative flex min-h-0 min-w-0 flex-auto overflow-hidden"
      data-slot="stack"
    >
      <div class="absolute inset-0 flex" data-slot="pane">
        {#key `${ID}:${again}`}
          <SessionPane
            active
            browsing={null}
            browsingCwd=""
            browsingHarness="claude"
            focused
            viewId={ID}
            visible
          />
        {/key}
      </div>
    </div>
    {#if lent}
      <!-- The composer's box, as PaneLeaf docks it over the transcript. -->
      <div class="pointer-events-none absolute inset-0 z-1" data-slot="dock">
        <Composer
          fleet={composerFleet}
          {...composerOf(lent)}
          showing={ID}
          trayRows={[
            { delegatesOf: lent.delegatesOf, id: ID, prompts: lent.prompts },
          ]}
        />
      </div>
    {/if}
  </div>
</div>
