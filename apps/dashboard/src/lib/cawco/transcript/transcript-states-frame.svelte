<script lang="ts" module>
  import { connectionState } from "#lib/cawco/hub/socket.svelte.js";
  import type { SaidPlace } from "#lib/cawco/pane-said.svelte.js";
  import {
    type ReadFault,
    type SessionState,
    sessionsState,
  } from "#lib/cawco/stores/sessions.svelte.js";
  import { workItemsState } from "#lib/cawco/stores/work-items.svelte.js";
  import type { Message } from "#lib/cawco/types.js";
  import {
    DELEGATES,
    SESSIONS,
    seedParts,
  } from "#lib/design-board/parts/fleet.js";

  // The parts' fleet, once a page (fleet.ts), and a hub this page has had:
  // the band speaks of a drop only on a page that once reached the hub.
  seedParts();
  connectionState.status = "connected";

  // Only the connection changes from state to state: the fleet's delegate
  // asking for my go stands down, and the asking conversation's delegates
  // leave its tray, so nothing grows out of the composer.
  const asker = sessionsState.sessions[DELEGATES.needs];
  if (asker) {
    asker.pending = [];
  }
  for (const [id, item] of Object.entries(workItemsState.workItems)) {
    if (item.parentInstanceId === SESSIONS.asking) {
      delete workItemsState.workItems[id];
    }
  }

  /** A turn of the conversation, `minutes` ago. */
  const turn = (
    n: number,
    type: "user" | "assistant",
    content: string,
    minutes: number
  ): Message => ({
    id: `${SESSIONS.asking}-states-${n}`,
    instanceId: SESSIONS.asking,
    type,
    content,
    timestamp: new Date(Date.now() - minutes * 60_000).toISOString(),
    metadata: {},
  });

  /** A handful of short turns, the asking conversation's whole history here. */
  const SAID = (() => {
    const held = sessionsState.sessions[SESSIONS.asking];
    if (!held) {
      return null;
    }
    const said = [
      turn(
        1,
        "user",
        "Why does the migration check refuse the nightly branch?",
        14
      ),
      turn(
        2,
        "assistant",
        "It reads a migration that hasn't run yet as the branch being ahead, so it refuses a branch that is only behind.",
        13
      ),
      turn(3, "user", "Can it run the pending ones on a copy first?", 9),
      turn(
        4,
        "assistant",
        "Yes. I'll copy the hub's database, run what's pending on the copy, and refuse only if one of them fails.",
        8
      ),
      turn(5, "user", "Do that.", 6),
    ];
    held.blocks = said;
    held.messages = said;
    return { blocks: said, messages: said };
  })();

  /** Where each direction says the connection: the tab's title, the composer, or as the app says it today. */
  export const PLACEMENTS = {
    "In the title": "title",
    "In the composer": "composer",
    Today: null,
  } as const satisfies Record<string, SaidPlace | null>;
  export type Placement = keyof typeof PLACEMENTS;

  /**
   * The states a conversation's connection can be in, as the dial names
   * them: what the hub, the machine and the reader's scroll bring the pane
   * to, and whether any of it had been read yet. Turning the dial from one
   * to another plays the pane's own move between them (the hub back after a
   * drop, the older turns in after they were coming).
   */
  export const CONNECTION_STATES = {
    "Caught up": { situation: "Caught up", held: true },
    Opening: { situation: "Opening", held: false },
    "Couldn't open": { situation: "Read failed", held: false },
    "Offline as it opens": { situation: "Machine offline", held: false },
    "Older turns loading": { situation: "Older turns coming", held: true },
    "Older turns failed": { situation: "Older turns failed", held: true },
    "Hub dropped": { situation: "Hub dropped", held: true },
    "Hub updating": { situation: "Hub updating", held: true },
    "Hub back": { situation: "Hub back", held: true },
    "Machine reconnecting": { situation: "Machine reconnecting", held: true },
    "Machine offline": { situation: "Machine offline", held: true },
    "Newest turns failed": { situation: "Read failed", held: true },
    "Continued elsewhere": { situation: "Continued elsewhere", held: true },
  } as const satisfies Record<
    string,
    { situation: TranscriptState; held: boolean }
  >;
  export type ConnectionState = keyof typeof CONNECTION_STATES;

  /** What the hub, the machine and the reader's scroll bring the pane to. */
  const TRANSCRIPT_STATES = [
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
  type TranscriptState = (typeof TRANSCRIPT_STATES)[number];
</script>

<script lang="ts">
  /**
   * A conversation's pane as the app lays it out, live: the connection band
   * under the bar (Shell, HubBand), the real conversation pane (SessionPane:
   * its transcript, its named states) and the group's composer docked over
   * its foot (PaneLeaf), over the parts' fleet (fleet.ts): a handful of
   * short turns about the migration check, no ask and no delegates. `connection`
   * writes what the hub and the machine would have said into the stores the
   * pane reads, so each turn of its dial plays the pane's own move from the
   * state before; `placement` is where the direction on show says it.
   */
  import { untrack } from "svelte";
  import HubBand from "#lib/cawco/HubBand.svelte";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { saidPlace } from "#lib/cawco/pane-said.svelte.js";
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
    connection = "Caught up",
    placement = "Today",
    again = 0,
  }: {
    /** The connection state the dial has the conversation in. */
    connection?: ConnectionState;
    /** Where the direction on show says it: the tab's title, the composer, or as the app says it today. */
    placement?: Placement;
    /** Counts the presses that open the conversation again from its start. */
    again?: number;
  } = $props();

  const situation = $derived<TranscriptState>(
    CONNECTION_STATES[connection].situation
  );
  const holding = $derived<boolean>(CONNECTION_STATES[connection].held);
  const place = $derived<SaidPlace | null>(PLACEMENTS[placement]);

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
</div>
