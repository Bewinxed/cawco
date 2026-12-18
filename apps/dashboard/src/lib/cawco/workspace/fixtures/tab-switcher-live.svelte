<script lang="ts" module>
  import { detach } from "@cawco/core/detach";
  import { MINUTE_MS } from "@cawco/core/time";
  import { startPageWorkspace } from "#lib/cawco/fixtures/page-workspace.js";
  import { standHub } from "#lib/cawco/hub/hub-fixture.js";
  import { patchBoardRows, rowById } from "#lib/cawco/stores/board.svelte.js";
  import {
    partsHub,
    SESSIONS,
    seedParts,
  } from "#lib/design-board/parts/fleet.js";

  // The page's workspace, started as the app starts it, before the fleet
  // opens its conversation in it; then the parts' fleet, once a page
  // (fleet.ts): four projects, nine sessions.
  startPageWorkspace();
  seedParts();
  detach(standHub(partsHub), "story hub");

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
   * parts' fleet, twelve of its sessions open as tabs: hold a tab and rest
   * for its menu, or hold it and slide for the list of the strip's open
   * tabs. What the dials tune (the arming time, the menu's rest, what a
   * slide does once the menu is open) is the hold's own tuning
   * (tab-switcher.svelte.ts).
   */
  import { untrack } from "svelte";
  import Shell from "#lib/cawco/Shell.svelte";
  import {
    closeSwitcher,
    openSwitcher,
    switcher,
    switcherTune,
  } from "#lib/cawco/workspace/tab-switcher.svelte.js";
  import { workspace } from "#lib/cawco/workspace/workspace.svelte.js";
  import { relayInFrames } from "./frame-relay";

  let {
    armMs = 400,
    restMs = 300,
    menuMove = "items",
    again = 0,
  }: {
    /** How long a still finger holds a tab before it is armed, ms. */
    armMs?: number;
    /** How long an armed finger rests before the tab's menu opens, ms. */
    restMs?: number;
    /** A finger that moves once the menu is open: onto its items, or into the list. */
    menuMove?: "items" | "switcher";
    /** Presses of Start again. */
    again?: number;
  } = $props();

  /** The row a slide has lit in the first look: a bug from a client project, an hour into the day. */
  const LIT = idOf(68);

  /**
   * The first look: the list out from the strip's second tab as a slide
   * has it, a row lit, once the strip is laid out. A tap outside puts it
   * away, and the strip is there to hold.
   */
  function showList() {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const [, tab] = document.querySelectorAll<HTMLElement>(
          '[data-session-tabs] [data-slot="tab"]'
        );
        if (!tab) {
          return;
        }
        openSwitcher(workspace.focusedLeafId, tab, SESSIONS.working, "shown");
        switcher.lit = LIT;
      })
    );
  }

  $effect.pre(() => {
    switcherTune.armMs = armMs;
    switcherTune.restMs = restMs;
    switcherTune.menuMove = menuMove;
  });

  /**
   * The strip as it starts, and again at each press of Start again
   * (`press`, read so the press reruns it): these tabs and no others, the
   * same one in front, and the list out as a slide has it.
   */
  function start(press: number) {
    untrack(() => {
      if (press < 0) {
        return;
      }
      closeSwitcher();
      // The strip holds these and no others, whatever the page kept.
      for (const leaf of workspace.leaves) {
        for (const id of [...leaf.tabs]) {
          if (!TABS.includes(id)) {
            workspace.close(id);
          }
        }
      }
      for (const id of TABS) {
        workspace.reveal(id);
      }
      showList();
    });
  }
  $effect.pre(() => start(again));
</script>

<!-- The frame is the window: the shell fills it, as it fills the page. -->
<div class="flex h-dvh w-dvw min-w-0 contain-layout" {@attach relayInFrames}>
  <Shell>
    {#snippet children()}{/snippet}
  </Shell>
</div>
