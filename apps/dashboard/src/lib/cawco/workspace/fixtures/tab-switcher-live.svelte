<script lang="ts" module>
  import { MINUTE_MS } from "@cawco/core/time";
  import { startPageWorkspace } from "#lib/cawco/fixtures/page-workspace.js";
  import { patchBoardRows, rowById } from "#lib/cawco/stores/board.svelte.js";
  import { SESSIONS, seedParts } from "#lib/design-board/parts/fleet.js";

  // The page's workspace, started as the app starts it, before the fleet
  // opens its conversation in it; then the parts' fleet, once a page
  // (fleet.ts): four projects, nine sessions. The hub it stands on is its
  // states file's (`beforeEach`).
  startPageWorkspace();
  seedParts();

  /** A session's id past the fleet's own (sidebar-fixture `idOf`). */
  const idOf = (n: number) =>
    `51deb0a2-0000-4000-8000-${String(n).padStart(12, "0")}`;

  /**
   * The rest of a day's open conversations, as a person who works across
   * four projects keeps them: [n, project, title, minutes since it moved].
   */
  const OPEN: [number, string, string, number][] = [
    [
      60,
      "p-cockpit",
      "Phone tab switcher: hold a tab, slide to any conversation",
      2,
    ],
    [
      61,
      "p-cockpit",
      "Why does the composer lose its draft after a hub restart",
      9,
    ],
    [
      62,
      "p-cockpit",
      "Fold the sidebar's Recent into Projects when there are fewer than five",
      41,
    ],
    [63, "p-cockpit", "Daemon update rolls back on build-box", 95],
    [
      64,
      "p-cockpit",
      "Measure the transcript's first paint on an iPhone 15 over tailnet",
      180,
    ],
    [
      65,
      "p-landing",
      "Pricing table for teams, three tiers and an annual toggle",
      6,
    ],
    [66, "p-landing", "Write the launch post for the canvas", 33],
    [67, "p-landing", "Open Graph images for every docs page", 260],
    [
      68,
      "p-northwind",
      "Invoice PDF totals are off by one cent after the VAT change",
      4,
    ],
    [
      69,
      "p-northwind",
      "Map Northwind's legacy customer IDs onto the new accounts table",
      52,
    ],
    [70, "p-northwind", "Stripe webhook retries pile up on staging", 120],
    [71, "p-northwind", "Onboarding emails, day 1 to day 14", 410],
    [
      72,
      "p-evals",
      "Compare long-context recall at 200k against last week's run",
      15,
    ],
    [73, "p-evals", "Flaky grader on the tool-use suite", 300],
    [74, "", "Book flights for the Lisbon offsite", 22],
    [75, "", "Summarise the Q3 board deck", 700],
  ];
  const NAME: Record<string, string> = {
    "p-cockpit": "cockpit",
    "p-landing": "caw-landing",
    "p-northwind": "Northwind onboarding and billing migration",
    "p-evals": "agent-evals",
  };

  const base = rowById(SESSIONS.idle);
  if (base) {
    const now = Date.now();
    patchBoardRows(
      OPEN.map(([n, project, title, minutes]) => ({
        ...base,
        id: idOf(n),
        sessionId: idOf(n),
        title,
        projectId: project || null,
        cwd: project ? `/srv/${NAME[project]}` : "/home/omar",
        status: "sleeping",
        wroteAt: now - minutes * MINUTE_MS,
        updatedAt: now - minutes * MINUTE_MS,
        turnEndedAt: now - minutes * MINUTE_MS,
        seenAt: now - minutes * MINUTE_MS + MINUTE_MS,
        createdAt: now - minutes * MINUTE_MS - 60 * MINUTE_MS,
      })),
      []
    );
  }
  /**
   * The twelve the strip holds open, of the fleet's twenty-five sessions,
   * the one in front last: a day's working set across four projects and a
   * chat in none. The rest are sessions the rail lists and no tab holds.
   */
  const TABS = [
    idOf(60),
    idOf(61),
    idOf(63),
    SESSIONS.asking,
    idOf(65),
    SESSIONS.long,
    idOf(68),
    SESSIONS.unread,
    SESSIONS.failed,
    idOf(72),
    idOf(74),
    SESSIONS.working,
  ];
</script>

<script lang="ts">
  /**
   * The phone's tab switcher (tsk-731), live in the real Shell over the
   * parts' fleet, twelve of its sessions open as tabs. It opens on the list
   * as the tab menu's All open opens it; a press on the bar puts it away,
   * and a hold anywhere on the bar and a slide bring it back.
   */
  import { untrack } from "svelte";
  import Shell from "#lib/cawco/Shell.svelte";
  import {
    arming,
    closeSwitcher,
    openSwitcher,
  } from "#lib/cawco/workspace/tab-switcher.svelte.js";
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import { relayInFrames } from "./frame-relay";

  let {
    open = TABS.length,
    listed = true,
    armMs = 400,
    again = 0,
  }: {
    /** How many of the twelve the bar holds, the one in front always among them. */
    open?: number;
    /** It starts on the list, as All open shows it, when all twelve are open. */
    listed?: boolean;
    /** How long a still finger holds the bar before the hold is armed, ms: the graph's dial. */
    armMs?: number;
    /** Presses of Start again. */
    again?: number;
  } = $props();

  /** The first look: the list out from the bar, as All open shows it. */
  function showList() {
    openSwitcher(workspace.focusedLeafId, "tapped");
  }

  /**
   * The bar as it starts, and again at each press of Start again (`press`,
   * read so the press reruns it): these tabs and no others, the same one in
   * front, and with all twelve, the list out as All open opens it.
   */
  function start(press: number, count: number) {
    untrack(() => {
      if (press < 0) {
        return;
      }
      closeSwitcher();
      // The bar holds these and no others, whatever the page kept.
      const held = TABS.slice(-Math.max(1, count));
      for (const leaf of workspace.leaves) {
        for (const id of [...leaf.tabs]) {
          if (!held.includes(id)) {
            workspace.close(id);
          }
        }
      }
      for (const id of held) {
        workspace.reveal(id);
      }
      if (count === TABS.length && listed) {
        showList();
      }
    });
  }
  $effect.pre(() => start(again, open));
  $effect.pre(() => {
    arming.ms = armMs;
  });
</script>

<!-- The frame is the window: the shell fills it, as it fills the page. -->
<div class="flex h-dvh w-dvw min-w-0 contain-layout" {@attach relayInFrames}>
  <Shell>
    {#snippet children()}{/snippet}
  </Shell>
</div>
