<script lang="ts" module>
  import { connectionState } from "#lib/cawco/hub/socket.svelte.js";
  import { session } from "#lib/cawco/stores/sessions.svelte.js";
  import type { Message } from "#lib/cawco/types.js";
  import { SESSIONS, seedParts } from "#lib/design-board/parts/fleet.js";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /**
   * The conversation on show: the fleet's idle one, "Usage tracker cleanup"
   * on build-box, which waits on no ask and started no delegates, so only
   * its connection moves.
   */
  const ID = SESSIONS.idle;

  /** A turn of the conversation, `minutes` ago. */
  const turn = (
    n: number,
    type: "user" | "assistant",
    content: string,
    minutes: number
  ): Message => ({
    id: `${ID}-wave-${n}`,
    instanceId: ID,
    type,
    content,
    timestamp: new Date(Date.now() - minutes * 60_000).toISOString(),
    metadata: {},
  });

  // Its history, read before the hub drops: enough short turns to reach the
  // composer, as a conversation under way stands, so the wave from below
  // dims its latest turns.
  {
    const said = [
      turn(
        1,
        "user",
        "The usage tracker still writes a row per token. Can it write one per turn?",
        24
      ),
      turn(
        2,
        "assistant",
        "Yes. It can sum a turn's tokens as they stream and write the row when the turn ends.",
        23
      ),
      turn(3, "user", "And the rows it already wrote?", 19),
      turn(
        4,
        "assistant",
        "A migration can fold them by turn. I'll run it on a copy of the database first.",
        18
      ),
      turn(5, "user", "Do that.", 16),
      turn(
        6,
        "assistant",
        "The copy folded 1,284,903 token rows into 41,276 turn rows in 38 seconds. Totals per session match to the token.",
        9
      ),
      turn(7, "user", "Any session where they don't?", 7),
      turn(
        8,
        "assistant",
        "None. Two sessions had turns cut off by a restart; their partial rows fold into one row each, marked partial.",
        6
      ),
      turn(9, "user", "Good. Run it on the real one tonight.", 4),
      turn(
        10,
        "assistant",
        "Scheduled for 02:00, after the nightly backup. I'll post the counts here when it finishes.",
        3
      ),
    ];
    const held = session(ID);
    held.machineId = "m-build-box";
    held.cwd = "/srv/cockpit";
    held.harness = "claude";
    held.initialized = true;
    held.blocks = said;
    held.messages = said;
  }

  /** The hub answering, as every run starts and ends. */
  function hubUp(): void {
    connectionState.status = "connected";
    connectionState.failed = false;
    connectionState.retryAt = null;
    connectionState.restart = null;
  }

  /** The hub stopped answering, tried again in a few seconds. */
  function hubDropped(): void {
    connectionState.status = "disconnected";
    connectionState.failed = true;
    connectionState.retryAt = Date.now() + 9000;
    connectionState.restart = null;
  }
</script>

<script lang="ts">
  /**
   * A conversation's pane as the app lays it out, live, losing its hub and
   * getting it back: the real conversation pane (SessionPane: its transcript
   * and its connection's wave) and the group's composer docked over its foot
   * (PaneLeaf), over the parts' fleet (fleet.ts). Once the pane stands
   * drawn, the hub drops and the wave goes out; the pane holds lost a beat
   * while its line is read; the hub comes back and the wave with it,
   * leaving the pane as it was. The wave rises from under the composer,
   * and the composer grows a row that says the state while it is lost
   * and the beat it is back (Composer `saidRow`).
   */
  import { onMount, untrack } from "svelte";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import { setPaneFleet } from "#lib/cawco/preview/pane-fleet.js";
  import SessionPane from "#lib/cawco/SessionPane.svelte";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import {
    composerBindings,
    composerOf,
  } from "#lib/cawco/workspace/composer-dock.svelte.js";
  import PaneTabs from "#lib/cawco/workspace/PaneTabs.svelte";
  import type { LeafNode } from "#lib/cawco/workspace/workspace.svelte.js";
  import { hangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";

  let {
    again = 0,
  }: {
    /** Play again: each press replays the arc from the start. */
    again?: number;
  } = $props();

  setPaneFleet(fleetPane);
  provideMarkdownFleet(() => liveMarkdown);
  const uid = $props.id();
  const layer = hangLayer(uid);

  const lent = $derived(composerBindings.get(ID));

  // Null as it starts, as LadderRoot's `ref` falls back to: a binding
  // given undefined for a prop with a fallback throws (Svelte's
  // `props_invalid_value`), and the frame drew nothing.
  let root = $state<HTMLElement | null>(null);

  /** The conversation's tab row as a group holds it: this one in front, two more beside it. */
  const leaf = $state<LeafNode>({
    id: "connection-wave",
    t: "l",
    tabs: [ID, SESSIONS.working, SESSIONS.long],
    active: ID,
  });

  /**
   * A graph draws several frames on one page over one socket store, and a
   * pane opened while disconnected stands dimmed with no wave: each run
   * starts on a hub the page holds.
   */
  hubUp();

  /**
   * The pane has its rows drawn: every row the list put in measured and
   * shown (virtua writes `visibility: hidden` on an item until it has its
   * size). The wave bends a picture of what is on screen, so the drop waits
   * for it; heard as the pane mounted, the wave bent a blank pane.
   */
  let drawn = $state(false);
  let unwatch = (): void => undefined;
  function watchDrawn(): void {
    unwatch();
    let frame = 0;
    const check = (): void => {
      const pane = root?.querySelector("[data-slot=pane]");
      if (pane && !pane.querySelector('[style*="visibility: hidden"]')) {
        drawn = true;
        return;
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    unwatch = () => cancelAnimationFrame(frame);
  }
  onMount(() => {
    watchDrawn();
    return () => unwatch();
  });

  /**
   * Each Play again replays the arc: the
   * pane is drawn anew on a hub that answers (`{#key replay}`, a fresh wave
   * at rest), and the drop waits until it stands drawn again.
   */
  const replay = $derived(again);
  let replayedFor = untrack(() => replay);
  $effect.pre(() => {
    const now = replay;
    untrack(() => {
      if (now === replayedFor) {
        return;
      }
      replayedFor = now;
      hubUp();
      drawn = false;
      watchDrawn();
    });
  });

  /** The beat the pane holds lost once the wave is out (SessionPane's `outMs`, twice the loop), its line read. */
  const HELD_MS = 1500;

  // The arc, once the pane stands drawn: the hub drops, holds, and comes back.
  $effect(() => {
    if (!drawn) {
      return;
    }
    untrack(hubDropped);
    const back = setTimeout(hubUp, dur("--duration-loop") * 2 + HELD_MS);
    return () => clearTimeout(back);
  });
</script>

<div class="flex h-dvh w-dvw">
  <LadderRoot bind:ref={root}>
    <div
      class="relative flex min-h-0 min-w-0 flex-auto flex-col overflow-hidden contain-layout"
      data-hang-layer={layer.id}
      data-slot="leaf"
    >
      <PaneTabs {leaf} />
      <div
        data-slot="under-strip"
        class="relative flex min-h-0 min-w-0 flex-auto flex-col"
      >
        <div
          class="relative flex min-h-0 min-w-0 flex-auto overflow-hidden"
          data-slot="stack"
        >
          {#key replay}
            <div class="absolute inset-0 flex" data-slot="pane">
              <SessionPane
                active
                browsing={null}
                browsingCwd=""
                browsingHarness="claude"
                focused
                viewId={ID}
                visible
              />
            </div>
          {/key}
        </div>
        {#if lent}
          <!-- The composer's box, as PaneLeaf docks it over the transcript. -->
          <div
            class="pointer-events-none absolute inset-0 z-1"
            data-slot="dock"
          >
            <Composer
              fleet={composerFleet}
              {...composerOf(lent)}
              showing={ID}
              trayRows={[
                {
                  delegatesOf: lent.delegatesOf,
                  id: ID,
                  prompts: lent.prompts,
                  recap: lent.recap,
                  recapStands: lent.recapStands,
                  trayStands: lent.trayStands,
                },
              ]}
            />
          </div>
        {/if}
      </div>
    </div>
  </LadderRoot>
</div>
