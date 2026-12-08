<script lang="ts" module>
  import type { WorkItemSummary } from "@cawco/core/protocol";
  import { MINUTE_MS } from "@cawco/core/time";
  import { delegateWaitWords } from "@cawco/core/words/delegate-waits";
  import { idOf } from "#lib/cawco/sidebar-fixture.js";
  import { session } from "#lib/cawco/stores/sessions.svelte.js";
  import { takeWorkItem } from "#lib/cawco/stores/work-items.svelte.js";
  import { admit } from "#lib/cawco/transcript/tray.svelte.js";
  import { seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /**
   * A session whose oldest delegate is queued behind another's files: its
   * chip first in the row, then the work it waits for, one waiting to land
   * and one at work. On a session of its own, so the other trays on the
   * page stay as they are.
   */
  const asker = idOf(60);
  const line = {
    queued: idOf(61),
    blocker: idOf(62),
    landing: idOf(63),
    working: idOf(64),
  } as const;
  const BLOCKER = "Restyle the composer's send row";

  const work = (
    instanceId: string,
    title: string,
    minutes: number,
    more: Partial<WorkItemSummary> = {}
  ): WorkItemSummary => ({
    id: `wi-queue-${instanceId.slice(-2)}`,
    instanceId,
    parentInstanceId: asker,
    title,
    state: "running",
    createdAt: Date.now() - minutes * MINUTE_MS,
    endedAt: null,
    firstLines: { brief: title, result: "", error: "" },
    machinePaused: null,
    stalled: null,
    queued: null,
    checkQueue: null,
    waitReason: null,
    waitUntil: null,
    ...more,
  });

  const WORK: WorkItemSummary[] = [
    work(line.queued, "Fold outcome cards into the tray", 70, {
      state: "starting",
      queued: {
        owns: [
          "apps/dashboard/src/lib/cawco/*.svelte",
          "apps/dashboard/src/lib/cawco/outcome/**",
        ],
        paused: null,
        ...delegateWaitWords.behind(
          BLOCKER,
          "apps/dashboard/src/lib/cawco/*.svelte"
        ),
      },
    }),
    work(line.blocker, BLOCKER, 55),
    work(line.landing, "Stop polls re-sending items already seen", 30, {
      checkQueue: {
        ...delegateWaitWords.landing(
          "main",
          "“Trim the hub's boot log” (9c41e2aa)",
          1
        ),
        since: Date.now() - 4 * MINUTE_MS,
      },
    }),
    work(line.working, "Probe whether agy can hide its own tools", 12),
  ];

  for (const one of WORK) {
    takeWorkItem({ kind: "work_item", instanceId: asker, item: one });
    // At work before the page loaded: their chips are simply there.
    admit(one.instanceId, "none");
  }
  for (const id of Object.values(line)) {
    session(id).initialized = true;
  }
</script>

<script lang="ts">
  /**
   * A delegate tray (above) whose first chip is queued behind another
   * delegate's files, on its row over the real composer, light beside dark.
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import SchemePair from "./SchemePair.svelte";

  const frame = $props.id();
  /** Each pane's own draft, empty. */
  const drafts = { light: new ComposerDraft(), dark: new ComposerDraft() };

  /** A press the fixture answers with nothing: sending is the conversation's. */
  const nothing = () => undefined;
</script>

<SchemePair>
  {#snippet children(scheme)}
    <div class="relative h-56 min-w-0 overflow-clip bg-bg contain-layout">
      <div class="pointer-events-none absolute inset-0 z-1">
        <Composer
          agentName="Claude Code"
          draft={drafts[scheme]}
          fleet={composerFleet}
          onstop={nothing}
          onsubmit={nothing}
          showing={`parts-tray-queued-${frame}-${scheme}`}
          trayRows={[
            {
              delegatesOf: asker,
              id: `parts-tray-queued-${frame}-${scheme}`,
            },
          ]}
        />
      </div>
    </div>
  {/snippet}
</SchemePair>
