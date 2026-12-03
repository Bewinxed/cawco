<script lang="ts" module>
  import { seedSidebar } from "../sidebar-fixture";

  // The fleet the sidebar reads, written once a page, as the hub's first
  // read would write it (sidebar-live).
  seedSidebar();
</script>

<script lang="ts">
  /**
   * The kit's empties in their real rooms, in one placement direction
   * (ui/empty placement.ts), inside the app's shell: the real sidebar on a
   * desk, the page beside it.
   *
   * - Decisions tab: a panel's empty filling a project's Decisions tab under
   *   its view strip, Caw beside its figure and his starters under the
   *   words.
   * - Decisions, Caw can't start: the same tab where Caw can't start: the figure,
   *   the words and New session alone.
   * - Configure page: a section's empty in a Configure page with other sections:
   *   Models CawCo uses, with no machine joined.
   * - Find, no match: a strip's empty in a list's room: Find in a conversation that
   *   matched nothing.
   *
   * Every press does what it does in the product, answered by nothing.
   */
  import { imageReadiness } from "@cawco/core/image-readiness";
  import type { ProjectStarter } from "#lib/cawco/project-tasks.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import {
    type EmptyPlacement,
    setEmptyPlacement,
  } from "#lib/components/ui/empty/placement.js";
  import { setSidebar } from "#lib/components/ui/sidebar/context.svelte.js";
  import { NO_MACHINES } from "../config/models/image-fixtures";
  import DecisionsView from "../decisions/DecisionsView.svelte";
  import type { ProjectDecisions } from "../decisions/decisions.svelte";
  import type { PlacesView } from "../find/conversation-find.svelte";
  import FindPlaces from "../find/FindPlaces.svelte";
  import {
    RESTING_LEAD,
    sitDownNowhere,
  } from "../project/caw-lead.fixture.js";
  import { PANE_INSET } from "../project/pane-inset.js";
  import ViewTabs from "../project/ViewTabs.svelte";
  import Sidebar from "../Sidebar.svelte";
  import ModelsPage from "./models-page.svelte";

  let {
    placement,
    room = "Decisions tab",
  }: {
    /** Where every empty in it places its figure and its words. */
    placement: EmptyPlacement;
    /** Which room the empty stands in. */
    room?: "Decisions tab" | "Decisions, Caw can't start" | "Configure page" | "Find, no match";
  } = $props();

  setEmptyPlacement(() => placement);
  setSidebar({ open: () => true, setOpen: () => undefined });

  const decisions: Pick<ProjectDecisions, "list" | "problem" | "read"> = {
    list: { graph: false, pages: [], problems: [] },
    problem: null,
    read: async () => undefined,
  };

  const STARTERS: ProjectStarter[] = [
    {
      glyph: "palette",
      text: "Lay out three directions for the onboarding screen and let me pick one",
      reason: "The onboarding screen has two open designs and no pick yet.",
      sources: [],
    },
    {
      glyph: "rocket",
      text: "Ask me which of the four open bugs ship in the Friday release",
      reason: "Four bugs are open against Friday's release and none is chosen.",
      sources: [],
    },
    {
      glyph: "system",
      text: "Should the hub keep a week of session logs, or a month?",
      reason: "Log retention came up twice in sessions this week.",
      sources: [],
    },
  ];

  const VIEWS = [
    { value: "board", label: "Board", draft: false, count: 0 },
    { value: "table", label: "Table", draft: false, count: 0 },
    { value: "routines", label: "Routines", draft: false, count: 0 },
    { value: "decisions", label: "Decisions", draft: false, count: 0 },
    { value: "settings", label: "Settings", draft: false, count: 0 },
  ];

  /** A conversation's find that nothing in it matched. */
  const NOTHING: PlacesView = {
    agent: "Claude Code",
    asking: false,
    at: null,
    close: () => undefined,
    counts: { all: 0, me: 0, agent: 0, tools: 0, delegates: 0 },
    filter: () => undefined,
    hub: {
      kind: "answered",
      counts: { me: 0, agent: 0, tools: 0, delegates: 0 },
      through: null,
    },
    index: null,
    need: () => undefined,
    pick: () => undefined,
    placeAt: () => null,
    retry: () => undefined,
    total: 0,
    type: () => undefined,
    viewId: "relay",
    whose: "all",
    words: "ETIMEDOUT",
  };

  const none = () => undefined;
  const readiness = imageReadiness(NO_MACHINES, null);
</script>

<!-- The shell: the rail on a desk, the page on its ground beside it. -->
<div class="flex h-190 w-full overflow-clip bg-bg-2" data-slot="shell">
  <aside
    class="flex w-rail min-w-0 flex-none border-e border-e-ui bg-bg max-desk:hidden"
    data-slot="rail"
  >
    <Sidebar narrow={false} />
  </aside>
  <main class="flex min-w-0 flex-auto flex-col overflow-y-auto">
    {#if room === "Decisions tab" || room === "Decisions, Caw can't start"}
      <!-- The project page: its view strip, then the view in its inset. -->
      <div
        class="flex min-w-0 items-center gap-space-3 pt-space-4 pe-space-6 pb-space-4 ps-space-6 max-desk:px-space-4"
        data-slot="strip"
      >
        <ViewTabs
          current="decisions"
          hrefOf={() => "#"}
          onchoose={none}
          views={VIEWS}
        />
      </div>
      <div class={["flex min-h-0 flex-auto flex-col", PANE_INSET]}>
        <DecisionsView
          canTalk={room === "Decisions tab"}
          card={null}
          {decisions}
          go={none}
          hrefOf={() => "#"}
          lead={RESTING_LEAD}
          now={Date.parse("2026-12-03T10:00:00Z")}
          onopentask={none}
          page={null}
          projectId="launch"
          projectName="Launch"
          sitDown={sitDownNowhere}
          starters={STARTERS}
          taskHref={() => "#"}
          taskOf={() => undefined}
        />
      </div>
    {:else if room === "Configure page"}
      <ModelsPage {readiness} />
    {:else}
      <!-- A conversation's find, as its layer rises over the composer. -->
      <div class="flex min-h-0 flex-auto flex-col justify-end p-space-4">
        <div class="mx-auto w-full max-w-182">
          <Elevated look="panel">
            <FindPlaces find={NOTHING} />
          </Elevated>
        </div>
      </div>
    {/if}
  </main>
</div>
