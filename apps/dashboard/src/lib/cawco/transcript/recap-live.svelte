<script lang="ts" module>
  /** Each drawing's session is its own, so what one answers is never another's. */
  let drawn = 0;
  const nextId = (asks: boolean) => {
    drawn += 1;
    // The story's hub answers a session's questions by its id (RecapCard.stories.ts).
    return `0f1e2d3c-${asks ? ASKS : "0000"}-4000-9000-${String(drawn).padStart(12, "0")}`;
  };
  /** The part of a session's id that says its tree put questions to the person. */
  export const ASKS = "a5c5";
  /** The page's word that the hub took an act of the card's: its route's last part, for session `id`. */
  export const RECAP_ACT = "recap-fixture:act";
</script>

<script lang="ts">
  /**
   * A session as the person comes back to it, the recap of their return
   * standing over its composer (RecapCard.stories.ts): the real pane (its
   * transcript, whose foot keeps the card's room) and the real composer over
   * it, as PaneLeaf docks them, under the real tab row, which a phone's bar
   * floats over. The mock stands at the client's stores and
   * the hub's routes: Close and a message put the recap away as the hub
   * does. The recap's last reply is the night's own, as the hub keeps it.
   */
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { onDestroy, untrack } from "svelte";
  import { BarGlass } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { hangLayer } from "#lib/components/ui/hang-card/hang-layer.js";
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import { IconSidebar } from "#lib/icons.js";
  import { track } from "#lib/platform/track.js";
  import { adoptInstances } from "../client.svelte";
  import { startPageWorkspace } from "../fixtures/page-workspace";
  import { provideMarkdownFleet } from "../markdown-fleet";
  import { liveMarkdown } from "../markdown-live";
  import { minimizedAsks } from "../minimized-asks.svelte";
  import NeedsCaw from "../NeedsCaw.svelte";
  import { fleetPane } from "../preview/fleet-pane.svelte";
  import { setPaneFleet } from "../preview/pane-fleet";
  import SessionPane from "../SessionPane.svelte";
  import { boardState } from "../stores/board.svelte";
  import { takeReturnRecap } from "../stores/recaps.svelte";
  import { blankSession, sessionsState } from "../stores/sessions.svelte";
  import type { Message } from "../types";
  import {
    composerBindings,
    composerOf,
  } from "../workspace/composer-dock.svelte";
  import PaneTabs from "../workspace/PaneTabs.svelte";
  import type { LeafNode } from "../workspace/workspace.svelte";
  import Composer from "./Composer.svelte";
  import { composerFleet } from "./composer-fleet";
  import {
    ASKED,
    lineOf,
    nightOf,
    PUSH,
    rowsFor,
    withReply,
  } from "./recap-fixtures";

  let {
    recap,
    asked = false,
    pushAsked = false,
    unfolded = false,
    again = 0,
    height = 780,
  }: {
    /** What the night left. */
    recap: ReturnRecap;
    /** The agent's question is parked in the composer too. */
    asked?: boolean;
    /** Its turn waits on a push's permission too, which the composer holds: the question is the recap's to list. */
    pushAsked?: boolean;
    /** Its bar was pressed: on a phone it is folded as the session opens. */
    unfolded?: boolean;
    /** Play again's presses: the night as it was left. */
    again?: number;
    /** The frame's height, px. */
    height?: number;
  } = $props();

  startPageWorkspace();
  setPaneFleet(fleetPane);
  provideMarkdownFleet(() => liveMarkdown);

  const ID = untrack(() => nextId(recap.waiting.length > 0));
  const frame = $props.id();
  const layer = hangLayer(frame);
  const leaf = $state<LeafNode>({
    id: `recap-${ID}`,
    t: "l",
    tabs: [ID],
    active: ID,
  });

  adoptInstances(rowsFor(ID));
  // The board and what is parked are read: the composer grows into an ask.
  boardState.liveRead = true;
  boardState.asksRead = true;
  const seeded = blankSession(ID);
  seeded.machineId = "build-box";
  seeded.cwd = "/home/you/cockpit";
  seeded.blocks = nightOf(
    ID,
    untrack(() => recap)
  );
  seeded.messages = [...seeded.blocks];
  seeded.initialized = true;
  sessionsState.sessions[ID] = seeded;
  const session = $derived(sessionsState.sessions[ID]);

  const stand = (one: ReturnRecap | null) =>
    takeReturnRecap({
      instanceId: ID,
      recap: one
        ? { instanceId: ID, line: `recap-${one.back}`, recap: one }
        : null,
    });
  /** The conversation says `rows`. */
  const tell = (rows: Message[]): void => {
    if (session) {
      session.blocks = rows;
      session.messages = [...rows];
    }
  };
  $effect.pre(() => {
    track(again);
    const night = recap;
    untrack(() => {
      tell(nightOf(ID, withReply(ID, night)));
      stand(withReply(ID, night));
    });
  });

  $effect.pre(() => {
    const parked = asked;
    const push = pushAsked;
    untrack(() => {
      if (session) {
        session.pending = parked
          ? [
              {
                heard: 0,
                instanceId: ID,
                requestId: `${ID}-asked`,
                toolName: "AskUserQuestion",
                input: {
                  questions: [
                    {
                      question: ASKED,
                      header: "Rename",
                      multiSelect: false,
                      options: [
                        { label: "Rename them here", description: "" },
                        {
                          label: "Leave them for a second one",
                          description: "",
                        },
                      ],
                    },
                  ],
                },
                presentation: {
                  asker: "Claude Code",
                  changes: [],
                  fields: [],
                  summary: ASKED,
                },
              },
            ]
          : [];
        if (push) {
          session.pending = [
            ...session.pending,
            {
              heard: 0,
              instanceId: ID,
              requestId: `${ID}-push`,
              toolName: "Bash",
              input: { command: "git push origin cawco/arabic-lint" },
              presentation: {
                asker: "Claude Code",
                changes: [],
                fields: [],
                summary: PUSH,
              },
            },
          ];
        }
      }
    });
  });

  $effect(() => {
    if (asked && unfolded) {
      // Once the pane has folded what waited as it opened.
      const press = setTimeout(
        () => minimizedAsks.set(`${ID}-asked`, false),
        600
      );
      return () => clearTimeout(press);
    }
  });

  /** Put away: the card goes and its line is drawn where it happened. */
  function putAway(): void {
    stand(null);
    tell(
      (session?.blocks ?? []).map((row) =>
        row.metadata?.recap?.stands ? lineOf(withReply(ID, recap), ID) : row
      )
    );
  }

  $effect(() => {
    const heard = (event: Event) => {
      if (!(event instanceof CustomEvent && event.detail.id === ID)) {
        return;
      }
      putAway();
    };
    addEventListener(RECAP_ACT, heard);
    return () => removeEventListener(RECAP_ACT, heard);
  });

  onDestroy(() => {
    stand(null);
    delete sessionsState.sessions[ID];
  });

  const lent = $derived(composerBindings.get(ID));
</script>

<div
  class="@container/shell relative isolate flex h-(--fixture-h) w-full flex-col overflow-clip text-tx contain-layout"
  data-hang-layer={layer.id}
  style:--fixture-h="{height}px"
  style:--shell-h="{height}px"
>
  <LadderRoot data-slot="leaf">
    <PaneTabs {leaf} />
    <!-- The phone's bar, floating over the two ends of the tab row as the
         shell's does (Shell `data-floating`): the sidebar's toggle and Caw's
         glass. A desk's bar hosts the tabs, so the row alone is it. -->
    <div
      class="pointer-events-none absolute inset-x-0 top-0 z-(--layer-bar) hidden h-top-bar items-center ps-top-inset-start pe-top-inset-end *:pointer-events-auto max-desk:flex"
    >
      <Button
        variant="ghost"
        size="icon-lg"
        look="burger"
        aria-label={sidebarWords.openNavigation}
        class="max-desk:self-start"
      >
        <IconSidebar class="size-icon-20" />
      </Button>
      <div class="ms-auto flex items-center self-stretch">
        <BarGlass>
          {#snippet head()}
            <NeedsCaw />
          {/snippet}
        </BarGlass>
      </div>
    </div>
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
        <div
          data-slot="dock"
          class="pointer-events-none absolute inset-y-0 start-0 z-1 w-(--share)"
          style:--share="{lent.transcriptShare * 100}%"
        >
          <Composer
            fleet={composerFleet}
            {...composerOf(lent)}
            onsubmit={putAway}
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
  </LadderRoot>
</div>
