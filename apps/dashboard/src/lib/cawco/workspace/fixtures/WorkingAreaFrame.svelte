<script lang="ts" module>
  /** Drawings made on this page: each frame's conversation is its own, so what one keeps (its Comments panel, its mode) is never another's. */
  let drawn = 0;
  const nextId = () => {
    drawn += 1;
    return `0f1e2d3c-0000-4000-8000-${String(drawn).padStart(12, "0")}`;
  };

  /**
   * What the preview overlay says between a stage page and its panel (the
   * proxy injects the overlay; a page nested in a states file has none, and
   * under the panel's own overlay a nested one stands down). Runs in the
   * frame, so its posts come from the frame's window.
   */
  const RELAY = `(() => {
    const say = (message) => parent.postMessage(message, location.origin);
    const ready = () => say({ type: "cawco:ready", url: location.href, title: document.title });
    const sheets = () => {
      for (const sheet of Object.values(window.__cawcoSheetsOnPage ?? {})) {
        say({ type: "cawco:sheet", sheet });
      }
    };
    addEventListener("cawco:sheet", (event) => say({ type: "cawco:sheet", sheet: event.detail }));
    for (const type of ["cawco:stage-reached", "cawco:stage-laid", "cawco:stage-scrolled", "cawco:stage-fault", "cawco:stage-differences", "cawco:stage-time", "cawco:stage-dials-written"]) {
      addEventListener(type, (event) => say({ type, ...event.detail }));
    }
    addEventListener("message", (event) => {
      if (event.source !== parent || !event.data?.type) return;
      const { type, ...detail } = event.data;
      if (type === "cawco:hello") { ready(); sheets(); }
      else if (type === "cawco:canvas-view") dispatchEvent(new CustomEvent(type, { detail: detail.view }));
      else if (type.startsWith("cawco:stage-")) dispatchEvent(new CustomEvent(type, { detail }));
    });
    ready();
    sheets();
  })();`;

  /**
   * Shown in CawCo's own panel, the overlay marks the page's root as headed,
   * and a side card under that mark meets its edges (SideSurface). This
   * drawing's card is the subject, so it keeps its float.
   */
  const keepFloat = () => {
    const root = document.documentElement;
    const lift = () => root.removeAttribute("data-cawco-headed");
    lift();
    const watch = new MutationObserver(lift);
    watch.observe(root, {
      attributes: true,
      attributeFilter: ["data-cawco-headed"],
    });
    return () => watch.disconnect();
  };

  /** Puts the relay in the panel's frame each time it loads (a load doesn't bubble, so this listens in capture). */
  const relayInFrames = (node: HTMLElement) => {
    const loaded = (event: Event) => {
      if (event.target instanceof HTMLIFrameElement) {
        const inner = event.target.contentDocument;
        const script = inner?.createElement("script");
        if (inner && script) {
          script.textContent = RELAY;
          inner.head.append(script);
        }
      }
    };
    node.addEventListener("load", loaded, true);
    return () => node.removeEventListener("load", loaded, true);
  };
</script>

<script lang="ts">
  /**
   * The working area as a states file draws it: the real tab strip, the real
   * SessionPane (its transcript and, through SideSplit, the preview panel
   * beside it) and the group's composer, laid out as PaneLeaf lays them out.
   * Only the client's stores are seeded, written as the client writes them
   * (a snapshot's rows, a hub pulse), and the workspace started once a page
   * as the app starts it (page-workspace.ts): a states file never starts
   * the app (start.ts), so nothing else writes them here; the app never
   * mounts this.
   */
  import type { PreviewMode } from "@cawco/core/comments/model";
  import type { InstanceRow, WorkItemSummary } from "@cawco/core/protocol";
  import { canvasPath } from "@cawco/core/stage";
  import { onDestroy, untrack } from "svelte";
  import { adoptInstances } from "#lib/cawco/client.svelte.js";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import {
    type PanePreview,
    setPaneFleet,
  } from "#lib/cawco/preview/pane-fleet.js";
  import SessionPane from "#lib/cawco/SessionPane.svelte";
  import { previewsState } from "#lib/cawco/stores/previews.svelte.js";
  import {
    blankSession,
    sessionsState,
    takePulseFrame,
  } from "#lib/cawco/stores/sessions.svelte.js";
  import { workItemsState } from "#lib/cawco/stores/work-items.svelte.js";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import { entered } from "#lib/cawco/transcript/tray.svelte.js";
  import type { Message } from "#lib/cawco/types.js";
  import {
    composerBindings,
    composerOf,
  } from "#lib/cawco/workspace/composer-dock.svelte.js";
  import PaneTabs from "#lib/cawco/workspace/PaneTabs.svelte";
  import type { LeafNode } from "#lib/cawco/workspace/workspace.svelte.js";
  import { hangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { store } from "#lib/platform/storage.js";
  import { startPageWorkspace } from "../../fixtures/page-workspace";

  let {
    path = canvasPath(["src/lib/cawco/transcript/Prompt.stories.ts"], {}),
    artifactName = "Ask in the composer",
    ask = "Judge the ask in each state: pin anything that reads wrong",
    comments = "open",
    mode = "interact",
  }: {
    /** Where the panel's frame opens, on this page's own origin. */
    path?: string;
    artifactName?: string;
    ask?: string;
    /** Whether the Comments panel stands, as the panel keeps it per conversation. */
    comments?: "open" | "shut";
    /** The preview's mode, as the panel keeps it per conversation. */
    mode?: PreviewMode;
  } = $props();

  // The page's workspace started as the app starts it, before the tabs
  // and the pane read it.
  startPageWorkspace();

  const ID = nextId();
  /** The artifact this drawing's conversation made: its own, as every artifact is one session's. */
  const ARTIFACT = ID.replace("0f1e2d3c", "0a0a0a0a");
  const OTHERS: [string, string][] = [
    ["0f1e2d3c-0000-4000-8000-000000000a02", "Fix tray chip overflow"],
    ["0f1e2d3c-0000-4000-8000-000000000a03", "Audit chip colours for contrast"],
  ];
  const now = Date.now();

  const SAID: [string, string][] = [
    [
      "The delegate card still reads like a log. Can we try it blind, from what a person needs while it runs?",
      "Yes. I'll hand a designer the states and nothing of today's card, so what comes back owes nothing to it.\n\nThe brief covers the whole life: waiting, working, checks, landed and failed.",
    ],
    [
      "Show me the longest name it could get.",
      "It's on the canvas as Long name: the title takes two lines and the path in the running line stays on one.",
    ],
    [
      "Open it next to this so I can comment.",
      "It's open beside the conversation. Pin anything that reads wrong and I'll fix it here.",
    ],
  ];

  function history(): Message[] {
    return SAID.flatMap(([asked, answer], n) => {
      const at = new Date(now - (30 - n * 8) * 60_000).toISOString();
      return [
        {
          id: `${ID}-user-${n}`,
          instanceId: ID,
          type: "user",
          content: asked,
          timestamp: at,
        } as Message,
        {
          id: `${ID}-asst-${n}`,
          instanceId: ID,
          type: "assistant",
          content: answer,
          timestamp: at,
        } as Message,
      ];
    });
  }

  const rowOf = (id: string, title: string): InstanceRow =>
    ({
      id,
      cwd: "/home/you/cockpit",
      harness: "claude",
      kind: "mainline",
      launchDir: "known",
      machineId: "build-box-frankfurt-02",
      sessionId: null,
      status: "running",
      title,
      updatedAt: now,
    }) as InstanceRow;

  adoptInstances([
    rowOf(ID, "Delegate card, blind attempt"),
    ...OTHERS.map(([id, title]) => rowOf(id, title)),
  ]);

  const session = blankSession(ID);
  session.machineId = "build-box-frankfurt-02";
  session.cwd = "/home/you/cockpit";
  session.messages = history();
  session.initialized = true;
  sessionsState.sessions[ID] = session;
  takePulseFrame({
    kind: "pulse",
    instanceId: ID,
    pulse: {
      activity: "working",
      at: now,
      busy: true,
      currentTool: null,
      instanceId: ID,
      runningSubagents: 0,
    },
  });

  const WORK = [
    "Move every remaining dashboard surface onto the new tokens",
    "Add a tray width test matrix",
  ];
  WORK.forEach((title, i) => {
    const item = {
      id: `wi-area-${i}`,
      instanceId: `ds-area-${i}`,
      parentInstanceId: ID,
      conversationInstanceId: null,
      machinePaused: null,
      stalled: null,
      title,
      state: "running",
      createdAt: now - (20 - i) * 60_000,
      endedAt: null,

      firstLines: { brief: title, result: "", error: "" },
      queued: null,
      checkQueue: null,
    } as WorkItemSummary;
    workItemsState.workItems[item.id] = item;
    entered.set(item.instanceId, "none");
  });

  const port = Number(location.port) || 80;
  // The panel's preview follows the story's args: the canvas keeps one live
  // instance and hands it each story's args in turn (component-canvas: a
  // story's args are inputs the live instance takes at any time).
  $effect.pre(() => {
    previewsState.previews[ID] = {
      kind: "preview",
      instanceId: ID,
      artifact: {
        id: ARTIFACT,
        kind: "component",
        name: "working-area-content",
        title: artifactName,
        ask,
      },
      artifacts: [ARTIFACT],
      // This page's own origin, however the panel reached it: through a preview
      // name its address has no port of its own.
      origin: location.origin,
      port,
      revision: "working-area-1",
      show: "working-area-1",
      source: { port, path },
      state: "open",
    } as PanePreview;
  });

  // The Comments panel stands or not, as the panel keeps it per conversation.
  store(
    "local",
    `cawco-preview-comments:${ID}`,
    untrack(() => comments)
  );
  store(
    "local",
    `cawco-preview-mode:${ID}`,
    untrack(() => mode)
  );

  // What this drawing seeded goes with it: a states file draws it again and
  // again, each time under a new id, and the client's stores outlive it.
  onDestroy(() => {
    delete sessionsState.sessions[ID];
    delete previewsState.previews[ID];
    WORK.forEach((_, i) => {
      delete workItemsState.workItems[`wi-area-${i}`];
      entered.delete(`ds-area-${i}`);
    });
  });

  setPaneFleet(fleetPane);
  const layerId = $props.id();
  const layer = hangLayer(layerId);

  const leaf = $state<LeafNode>({
    id: "working-area",
    t: "l",
    tabs: [ID, ...OTHERS.map(([id]) => id)],
    active: ID,
  });

  /**
   * The frame is a desk window's shape at whatever width the canvas draws it
   * (the stage's own 16:10, core stage.ts), so a wider stage is filled, never
   * framed in air; its height is the shell's the app's parts read.
   */
  let shellHeight = $state(0);
  const lent = $derived(composerBindings.get(ID));
</script>

<div
  class="@container/shell contain-layout relative flex aspect-16/10 w-full flex-col text-tx"
  data-hang-layer={layer.id}
  data-working-area
  style:--shell-h={`${shellHeight}px`}
  {@attach frameSize(
    (node: HTMLElement) => node.clientHeight,
    (value) => {
      shellHeight = value;
    }
  )}
  {@attach relayInFrames}
  {@attach keepFloat}
>
  <LadderRoot data-slot="leaf">
    <PaneTabs {leaf} />
    <div
      data-slot="under-strip"
      class="relative flex min-h-0 min-w-0 flex-auto flex-col"
    >
      <div
        data-slot="stack"
        class="relative flex min-h-0 min-w-0 flex-auto overflow-hidden"
      >
        <div data-slot="pane" class="absolute inset-0 flex">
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
      </div>
      {#if lent}
        <!-- The composer's box, as PaneLeaf docks it: over the transcript's
             share, and put away with the transcript when a side surface
             expands over the whole conversation. -->
        <div
          data-slot="dock"
          data-pane-leaf-away={lent.transcriptShare === 0 || undefined}
          class="pointer-events-none absolute inset-y-0 start-0 z-1 w-(--share) data-pane-leaf-away:invisible"
          inert={lent.transcriptShare === 0}
          style:--share="{lent.transcriptShare * 100}%"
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
                trayStands: lent.trayStands,
              },
            ]}
          />
        </div>
      {/if}
    </div>
  </LadderRoot>
</div>
