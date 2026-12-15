<script lang="ts" module>
  import type { ArtifactNeed } from "@cawco/core/artifact-needs";
  import { presentPermission } from "@cawco/core/permission-presentation";
  import type { WorkItemSummary } from "@cawco/core/protocol";
  import type { SessionPull } from "@cawco/core/session-pulls";
  import { MINUTE_MS } from "@cawco/core/time";
  import { delegateWaitWords } from "@cawco/core/words/delegate-waits";
  import { judgedWords } from "@cawco/core/words/judged";
  import { idOf } from "#lib/cawco/sidebar-fixture.js";
  import { takePermissionRequest } from "#lib/cawco/stores/asks.svelte.js";
  import { patchBoardRows, rowById } from "#lib/cawco/stores/board.svelte.js";
  import { takeArtifactNeeds } from "#lib/cawco/stores/needs.svelte.js";
  import { session } from "#lib/cawco/stores/sessions.svelte.js";
  import { takeWorkItem } from "#lib/cawco/stores/work-items.svelte.js";
  import { admit } from "#lib/cawco/transcript/tray.svelte.js";
  import { SESSIONS, seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /**
   * A session with a crowded tray, as a long afternoon leaves one: six
   * delegates in every state a chip says (the oldest waiting on a decision
   * page of its own, whose title is a whole sentence, one checked by the
   * Advisor, one with a question for me, one queued on files another owns,
   * one at work, one failed) and the two pull requests it opened. On the idle
   * session of the fleet, so the other trays on the page stay as they are.
   */
  const asker = SESSIONS.idle;
  const crowd = {
    page: idOf(50),
    checked: idOf(51),
    asking: idOf(52),
    queued: idOf(53),
    working: idOf(54),
    failed: idOf(55),
  } as const;

  const work = (
    instanceId: string,
    title: string,
    minutes: number,
    more: Partial<WorkItemSummary> = {}
  ): WorkItemSummary => ({
    id: `wi-crowd-${instanceId.slice(-2)}`,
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
    ...more,
  });

  const WORK: WorkItemSummary[] = [
    work(crowd.page, "Copy pass on the never-ran trigger note", 95),
    work(crowd.checked, "Split the colour tokens into palette and roles", 80, {
      checkQueue: {
        ...delegateWaitWords.held(judgedWords.beingChecked("Advisor")),
        since: Date.now() - 3 * MINUTE_MS,
      },
    }),
    work(crowd.asking, "Check which hubs still stand at 0141", 60),
    work(crowd.queued, "Retint the sidebar to the role tokens", 40, {
      queued: {
        owns: ["apps/dashboard/src/lib/tokens/**"],
        paused: null,
        ...delegateWaitWords.behind(
          "Split the colour tokens into palette and roles",
          "apps/dashboard/src/lib/tokens/**"
        ),
      },
    }),
    work(crowd.working, "Stop polls re-sending items already seen", 25),
    work(crowd.failed, "Probe whether agy can hide its own tools", 15, {
      state: "failed",
      endedAt: Date.now() - 2000,
      firstLines: {
        brief: "Probe whether agy can hide its own tools",
        result: "",
        error: "Its session ended before it reported.",
      },
    }),
  ];

  /** The decision page the oldest delegate waits on me for: its title a whole sentence. */
  const PAGE: ArtifactNeed = {
    artifactId: "art-crowd-trigger-note",
    artifactKind: "page",
    ask: "Pick how the never-ran trigger note reads",
    href: `/session/${crowd.page}`,
    instanceId: crowd.page,
    kind: "artifact",
    link: "[When a polled pull request or issue on another repo changes (a bot comment, a review)](cawco:artifact/art-crowd-trigger-note)",
    machineId: "",
    notNow: "notice-crowd-trigger-note",
    ownSend: true,
    parked: false,
    pending: [{ kind: "answers", answered: 0, asked: 2 }],
    project: null,
    raisedAt: Date.now() - 30 * MINUTE_MS,
    stop: { card: "note" },
    title:
      "When a polled pull request or issue on another repo changes (a bot comment, a review)",
    unsent: 0,
  };

  /** The pull requests it opened: one whose checks failed, one on a repository with no CI waiting for review. */
  const PULLS: SessionPull[] = [
    {
      checks: "red",
      ownedAt: Date.now() - 50 * MINUTE_MS,
      movedAt: null,
      head: null,
      problem: null,
      ref: "#48",
      repo: "auvred/golar",
      review: "required",
      state: "open",
      title: "Share one parse of each non-plugin file across programs",
      url: "https://github.com/auvred/golar/pull/48",
    },
    {
      checks: null,
      ownedAt: Date.now() - 45 * MINUTE_MS,
      movedAt: null,
      head: null,
      problem: null,
      ref: "#180",
      repo: "CAMeL-Lab/camel_tools",
      review: "none",
      state: "open",
      title: "Read diacritised input without dropping shadda",
      url: "https://github.com/CAMeL-Lab/camel_tools/pull/180",
    },
  ];

  const owner = rowById(asker);
  if (owner) {
    patchBoardRows([{ ...owner, pulls: PULLS }], []);
  }
  for (const pull of PULLS) {
    admit(`pull:${pull.url}`, "none");
  }
  for (const one of WORK) {
    takeWorkItem({ kind: "work_item", instanceId: asker, item: one });
    // At work before the page loaded: their chips are simply there.
    admit(one.instanceId, "none");
  }
  takeArtifactNeeds({ kind: "artifact.needs", needs: [PAGE], notices: [] });
  const ASK = {
    command: "ssh nimbus-build-02 sqlite3 ~/.cawco/hub.db .tables",
    description: "List the tables of the hub on nimbus-build-02",
  };
  takePermissionRequest({
    kind: "permission_request",
    instanceId: crowd.asking,
    requestId: "parts-crowd-ask",
    harness: "claude",
    input: ASK,
    toolName: "Bash",
    raisedAt: Date.now() - 4 * MINUTE_MS,
    presentation: presentPermission("Bash", ASK, {
      asker: "Check which hubs still stand at 0141",
      project: "cockpit",
      current: () => undefined,
      memory: () => undefined,
      projectName: () => undefined,
    }),
  });
  for (const id of Object.values(crowd)) {
    session(id).initialized = true;
  }
</script>

<script lang="ts">
  /**
   * A crowded delegate tray (above) on its row over the real composer: as
   * many chips as the row fits, from the oldest, the rest behind "+N", the
   * oldest standing at any width.
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import PartFrame from "./PartFrame.svelte";

  const frame = $props.id();
  /** The composer's draft, empty. */
  const draft = new ComposerDraft();

  /** A press the fixture answers with nothing: sending is the conversation's. */
  const nothing = () => undefined;
</script>

<PartFrame>
  <div class="relative h-56 min-w-0 overflow-clip ground-here contain-layout">
    <div class="pointer-events-none absolute inset-0 z-1">
      <Composer
        agentName="Claude Code"
        {draft}
        fleet={composerFleet}
        onstop={nothing}
        onsubmit={nothing}
        showing={`parts-tray-crowded-${frame}`}
        trayRows={[
          {
            delegatesOf: asker,
            id: `parts-tray-crowded-${frame}`,
          },
        ]}
      />
    </div>
  </div>
</PartFrame>
