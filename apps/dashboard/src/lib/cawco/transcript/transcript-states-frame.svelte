<script lang="ts" module>
  import { connectionState } from "#lib/cawco/hub/socket.svelte.js";
  import {
    type ReadFault,
    type SessionState,
    sessionsState,
  } from "#lib/cawco/stores/sessions.svelte.js";
  import { SESSIONS, seedParts } from "#lib/design-board/parts/fleet.js";

  // The parts' fleet, once a page (fleet.ts), and a hub this page has had:
  // the band speaks of a drop only on a page that once reached the hub.
  seedParts();
  connectionState.status = "connected";

  /**
   * The frames a page draws take their turns, one task each: every frame is
   * a whole conversation pane, about 300ms to mount, and a page drawing a
   * graph's sixty of them in one task held its main thread for 6.7s after
   * load, so the panel's hello went unanswered past its 3s and the graph
   * read as no page (core preview/reach.ts `PAGE_SILENT_MS`).
   */
  let turns: Promise<void> = Promise.resolve();
  function takeTurn(go: () => void): () => void {
    let live = true;
    turns = turns.then(
      () =>
        new Promise<void>((done) => {
          setTimeout(() => {
            if (live) {
              go();
            }
            done();
          });
        })
    );
    return () => {
      live = false;
    };
  }

  /** The asking conversation's history as the fleet seeded it, put back whenever the story holds its rows. */
  const SAID = (() => {
    const held = sessionsState.sessions[SESSIONS.asking];
    return held ? { blocks: held.blocks, messages: held.messages } : null;
  })();

  /** What the conversation's reader meets, as its stories name it. */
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
  import { onMount, untrack } from "svelte";
  import HubBand from "#lib/cawco/HubBand.svelte";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { type SaidPlace, saidPlace } from "#lib/cawco/pane-said.svelte.js";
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
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import { provideHangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { track } from "#lib/platform/track.js";

  let {
    situation = "Caught up",
    again = 0,
    place = null,
    held: holding = true,
  }: {
    /** The rows of the conversation are on screen: false, nothing of it has been read yet. */
    held?: boolean;
    /** Where the direction on show says the connection: the tab's title, the composer, or as the app says it today. */
    place?: SaidPlace | null;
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

  const ID = SESSIONS.asking;
  /** Nothing of the conversation read yet: its opening, or a first read that failed. */
  const bare = $derived(situation === "Opening" || !holding);
  const lent = $derived(composerBindings.get(ID));
  const MACHINE = "m-build-box";

  let root = $state<HTMLElement>();

  /** This frame's turn to mount has come (`takeTurn`). */
  let turned = $state(false);
  onMount(() =>
    takeTurn(() => {
      turned = true;
    })
  );

  // The direction on show says the connection in its place, before the
  // first frame draws it.
  $effect.pre(() => {
    saidPlace.current = place;
  });

  /** The conversation's tab row as a group holds it: this one in front, two more beside it. */
  const leaf = $state<LeafNode>({
    id: "transcript-states",
    t: "l",
    tabs: [SESSIONS.asking, SESSIONS.working, SESSIONS.long],
    active: SESSIONS.asking,
  });

  // Its history held or not: written before the pane reads it.
  $effect.pre(() => {
    const none = bare;
    const one = sessionsState.sessions[ID];
    untrack(() => {
      if (!(one && SAID)) {
        return;
      }
      one.blocks = none ? [] : SAID.blocks;
      one.messages = none ? [] : SAID.messages;
      one.initialized = !(none && situation === "Opening");
      one.loading = none && situation === "Opening";
    });
  });

  /** The situation before this one: the hub coming back is said only after it was away. */
  let before: TranscriptState | null = null;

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

  /** Why the newest turns aren't read, in `now`: its machine away, or the read failing. */
  function faultIn(now: TranscriptState, at: number): ReadFault | null {
    switch (now) {
      case "Machine reconnecting":
        return {
          reason: "offline",
          machineId: MACHINE,
          message: "build-box is offline",
          reconnectingUntil: at + 120_000,
        };
      case "Machine offline":
        return {
          reason: "offline",
          machineId: MACHINE,
          message: "build-box is offline",
        };
      case "Read failed":
        return { reason: "failed", message: "The hub took too long to answer" };
      case "Caught up":
      case "Opening":
      case "Older turns coming":
      case "Older turns failed":
      case "Hub dropped":
      case "Hub updating":
      case "Hub back":
      case "Continued elsewhere":
        return null;
    }
  }

  /** The turns before the first page, as a page read in front of it brings them. */
  const OLDER = (SAID?.messages ?? []).slice(0, 6).map((one, at) => ({
    ...one,
    id: `${one.id}-older`,
    timestamp: new Date(
      Date.parse(one.timestamp ?? "") - (90 - at) * 60_000
    ).toISOString(),
  }));

  const OLDER_STATES: TranscriptState[] = [
    "Older turns coming",
    "Older turns failed",
  ];

  /** The page before these, as `now` has it: on its way, failed, or come in with its turns in front. */
  function writeOlder(
    held: SessionState,
    now: TranscriptState,
    was: TranscriptState | null,
    none: boolean
  ): () => void {
    const older = OLDER_STATES.includes(now);
    const wasOlder = was !== null && OLDER_STATES.includes(was);
    held.cursor = older ? "parts-older-page" : null;
    held.hydrating = false;
    held.olderFault =
      now === "Older turns failed"
        ? { reason: "failed", message: "The hub took too long to answer" }
        : null;
    if (!none && SAID) {
      held.messages =
        wasOlder && now === "Caught up"
          ? [...OLDER, ...SAID.messages]
          : held.messages;
      held.blocks = held.messages;
    }
    return older && !wasOlder ? scrollToStart() : () => undefined;
  }

  /** The hub, as `now` has it: dropped, restarting for an update, or answering again after either. */
  function writeHub(
    now: TranscriptState,
    was: TranscriptState | null,
    at: number,
    timers: ReturnType<typeof setTimeout>[]
  ): void {
    const hubDown = now === "Hub dropped" || now === "Hub updating";
    connectionState.status = hubDown ? "disconnected" : "connected";
    connectionState.failed = now === "Hub dropped";
    connectionState.retryAt = now === "Hub dropped" ? at + 9000 : null;
    connectionState.restart =
      now === "Hub updating"
        ? { until: at + 90_000, version: "2026.12.04-nightly" }
        : null;
    if (now === "Hub back" && was !== "Hub dropped" && was !== "Hub updating") {
      // Opened here with no outage before it: the update's restart first.
      connectionState.status = "disconnected";
      connectionState.restart = {
        until: at + 90_000,
        version: "2026.12.04-nightly",
      };
      timers.push(
        setTimeout(() => {
          connectionState.restart = null;
          connectionState.status = "connected";
        }, 600)
      );
    }
  }

  /**
   * What the hub, the machine and the reader's scroll have brought the
   * pane to, written whole into the stores the pane reads each time it
   * changes: only what differs from the state before moves, as it would.
   */
  $effect(() => {
    const now = situation;
    track(again);
    const held = sessionsState.sessions[ID];
    const none = bare;
    const was = before;
    before = now;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let unscroll = (): void => undefined;
    untrack(() => {
      if (!(held && SAID)) {
        return;
      }
      const at = Date.now();
      unscroll = writeOlder(held, now, was, none);
      writeHub(now, was, at, timers);
      // The machine, and the read of the newest turns.
      const fault = faultIn(now, at);
      held.behind = none ? null : fault;
      held.readFault = none ? fault : null;
      held.continuedTo =
        now === "Continued elsewhere"
          ? {
              instanceId: SESSIONS.working,
              title: "Move the sidebar onto the kit's row grid and glyphs",
            }
          : null;
    });
    return () => {
      unscroll();
      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
  });
</script>

<div
  bind:this={root}
  class="@container/leaf level-pane flex h-dvh w-dvw min-w-0 flex-col overflow-hidden bg-(--ground)"
>
  {#if turned}
    <HubBand />
    <div
      class="relative flex min-h-0 min-w-0 flex-auto flex-col overflow-hidden contain-layout"
      data-hang-layer={layer.id}
      data-slot="leaf"
    >
      <PaneTabs {leaf} />
      <div
        class="relative flex min-h-0 min-w-0 flex-auto overflow-hidden"
        data-slot="stack"
      >
        <div class="absolute inset-0 flex" data-slot="pane">
          {#key again}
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
  {/if}
</div>
