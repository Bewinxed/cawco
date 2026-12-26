<script lang="ts" module>
  /** Each drawing's session is its own, so what one answers is never another's. */
  let drawn = 0;
  const nextId = () => {
    drawn += 1;
    return `0f1e2d3c-0000-4000-9000-${String(drawn).padStart(12, "0")}`;
  };
  /** The page's word that the hub put a session's note away, for session `id`. */
  export const NOTE_PUT_AWAY = "away-note-fixture:put-away";
</script>

<script lang="ts">
  /**
   * A session as the person comes back to it, the note it left them
   * standing over its composer, and the hub's offer to make it a project
   * behind it (AwayNoteCard.stories.ts): the real pane
   * (its transcript, whose foot keeps the card's room) and the real
   * composer over it, as PaneLeaf docks them, under the real tab row, which
   * a phone's bar floats over. The mock stands at the client's stores and
   * the hub's routes: Close puts the note away and "Not now" and "Create
   * project" answer the offer as the hub does; a message folds the note to
   * its bar as the pane does. With no note, no card.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { onDestroy, untrack } from "svelte";
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import { IconSidebar } from "#lib/icons.js";
  import { track } from "#lib/platform/track.js";
  import { noteArtifact } from "../artifact-names.svelte";
  import { adoptInstances } from "../client.svelte";
  import { startPageWorkspace } from "../fixtures/page-workspace";
  import { provideMarkdownFleet } from "../markdown-fleet";
  import { liveMarkdown } from "../markdown-live";
  import { minimizedCards, noteCardId } from "../minimized-cards.svelte";
  import NeedsCaw from "../NeedsCaw.svelte";
  import { fleetPane } from "../preview/fleet-pane.svelte";
  import { setPaneFleet } from "../preview/pane-fleet";
  import RailFloat from "../RailFloat.svelte";
  import SessionPane from "../SessionPane.svelte";
  import { takeAwayNote } from "../stores/away-notes.svelte";
  import { boardState } from "../stores/board.svelte";
  import { takeProjectOffer } from "../stores/offers.svelte";
  import { SessionState, sessionsState } from "../stores/sessions.svelte";
  import {
    composerBindings,
    composerOf,
  } from "../workspace/composer-dock.svelte";
  import DockBox from "../workspace/DockBox.svelte";
  import PaneTabs from "../workspace/PaneTabs.svelte";
  import type { LeafNode } from "../workspace/workspace.svelte";
  import {
    ASKED,
    nightOf,
    noteOf,
    offerOf,
    PAGES,
    rowsFor,
  } from "./away-note-fixtures";
  import Composer from "./Composer.svelte";
  import { composerFleet } from "./composer-fleet";

  let {
    note,
    asked = false,
    offered = false,
    folded = false,
    unfolded = false,
    again = 0,
    height = 780,
  }: {
    /** What the session left the person, as markdown; none, no card. */
    note: string | null;
    /** The agent's question is parked in the composer too. */
    asked?: boolean;
    /** The hub offers to make the session a project. */
    offered?: boolean;
    /** The note was folded to its bar. */
    folded?: boolean;
    /** The question's bar was pressed: on a phone it is folded as the session opens; else it stands folded to it. */
    unfolded?: boolean;
    /** Play again's presses: the note as it was left. */
    again?: number;
    /** The frame's height, px. */
    height?: number;
  } = $props();

  startPageWorkspace();
  setPaneFleet(fleetPane);
  provideMarkdownFleet(() => liveMarkdown);

  const ID = nextId();
  const leaf = $state<LeafNode>({
    id: `note-${ID}`,
    t: "l",
    tabs: [ID],
    active: ID,
  });

  adoptInstances(rowsFor(ID));
  for (const page of PAGES) {
    noteArtifact(page.id, {
      instanceId: ID,
      kind: "page",
      name: page.name,
      title: page.title,
    });
  }
  // The board and what is parked are read: the composer grows into an ask.
  boardState.liveRead = true;
  boardState.asksRead = true;
  const seeded = new SessionState(ID);
  seeded.machineId = "build-box";
  seeded.cwd = "/home/you/cockpit";
  seeded.blocks = nightOf(ID);
  seeded.messages = [...seeded.blocks];
  seeded.initialized = true;
  sessionsState.sessions[ID] = seeded;
  const session = $derived(sessionsState.sessions[ID]);

  const stand = (words: string | null) =>
    takeAwayNote({ instanceId: ID, note: words ? noteOf(ID, words) : null });
  const offer = (standing: boolean) =>
    takeProjectOffer({
      instanceId: ID,
      kind: "project_offer",
      offer: standing ? offerOf(ID) : null,
    });

  $effect.pre(() => {
    track(again);
    const words = note;
    const standing = offered;
    untrack(() => {
      stand(words);
      offer(standing);
    });
  });

  $effect.pre(() => {
    const parked = asked;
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
      }
    });
  });

  $effect(() => {
    if (asked) {
      const turn = unfolded ? minimizedCards.raise : minimizedCards.fold;
      // Once the pane has folded what waited as it opened.
      const press = setTimeout(() => turn(`${ID}-asked`), 600);
      return () => clearTimeout(press);
    }
  });

  /** Folds the note that stands, as a message sent under it does. */
  const foldNote = () => {
    const standing = lent?.awayNote;
    if (standing) {
      minimizedCards.fold(noteCardId(standing.note));
    }
  };
  $effect.pre(() => {
    const words = note;
    const down = folded;
    track(again);
    untrack(() => {
      if (words) {
        minimizedCards[down ? "fold" : "raise"](noteCardId(noteOf(ID, words)));
      }
    });
  });

  $effect(() => {
    const heard = (event: Event) => {
      if (event instanceof CustomEvent && event.detail.id === ID) {
        stand(null);
      }
    };
    addEventListener(NOTE_PUT_AWAY, heard);
    return () => removeEventListener(NOTE_PUT_AWAY, heard);
  });

  onDestroy(() => {
    stand(null);
    offer(false);
    delete sessionsState.sessions[ID];
  });

  const lent = $derived(composerBindings.get(ID));
</script>

<div
  class="@container/shell relative isolate flex h-(--fixture-h) w-full flex-col overflow-clip fold-flat text-tx contain-layout"
  style:--fixture-h="{height}px"
>
  <LadderRoot data-slot="leaf">
    <PaneTabs {leaf} />
    <!-- The phone's bar, floating over the two ends of the tab row as the
         shell's does (Shell `data-floating`): the sidebar's toggle, which
         on a phone floats under it instead (RailFloat), and Caw. A desk's
         bar hosts the tabs, so the row alone is it. -->
    <div
      class="pointer-events-none absolute inset-x-0 top-0 z-(--layer-bar) hidden h-top-bar items-center ps-top-inset-start pe-top-inset-end *:pointer-events-auto max-desk:flex"
    >
      <div
        class="flex h-top-bar items-center self-start ps-items pt-items max-phone:hidden"
      >
        <BarItem
          icon={IconSidebar}
          label={sidebarWords.openNavigation}
          tip={false}
        />
      </div>
      <div class="ms-auto flex items-center self-stretch">
        <div class="flex h-top-bar items-center pt-items">
          <NeedsCaw open={false} toggle={() => undefined} />
        </div>
      </div>
    </div>
    <div
      data-slot="under-strip"
      class="relative flex min-h-0 min-w-0 flex-auto flex-col max-phone:clears-bar-float"
    >
      <RailFloat />
      <div
        data-slot="stack"
        class="relative flex min-h-0 min-w-0 flex-auto overflow-hidden fold-flat"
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
        <DockBox {lent}>
          <Composer
            fleet={composerFleet}
            {...composerOf(lent)}
            onsubmit={foldNote}
            showing={ID}
            stacks={[
              {
                id: ID,
                awayNote: lent.awayNote,
                offer: lent.offer,
                trayStands: lent.trayStands,
              },
            ]}
          />
        </DockBox>
      {/if}
    </div>
  </LadderRoot>
</div>
