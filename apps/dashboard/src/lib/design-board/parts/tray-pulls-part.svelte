<script lang="ts" module>
  import type { SessionPull } from "@cawco/core/session-pulls";
  import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
  import { patchBoardRows, rowById } from "#lib/cawco/stores/board.svelte.js";
  import { admit } from "#lib/cawco/transcript/tray.svelte.js";
  import { SESSIONS, seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /**
   * The pull requests a session opened and owns, as the hub reads them, one
   * in each place an open request stands: approved, checks running, checks
   * failed, waiting for review on a repository with no CI, changes
   * requested, a draft. Three to a tray, so each stands on its row at a
   * desk's width.
   */
  const OPEN: SessionPull[] = [
    {
      checks: "green",
      ownedAt: Date.now() - 2 * HOUR_MS,
      movedAt: null,
      head: null,
      problem: null,
      ref: "#1067",
      repo: "inokawa/virtua",
      review: "approved",
      state: "open",
      title: "Keep momentum when a scroll starts before the last one's end",
      url: "https://github.com/inokawa/virtua/pull/1067",
    },
    {
      checks: "pending",
      ownedAt: Date.now() - 40 * MINUTE_MS,
      movedAt: null,
      head: null,
      problem: null,
      ref: "#12561",
      repo: "excalidraw/excalidraw",
      review: "none",
      state: "open",
      title: "Keep a frame's children when it is pasted into another scene",
      url: "https://github.com/excalidraw/excalidraw/pull/12561",
    },
    {
      checks: "red",
      ownedAt: Date.now() - 25 * MINUTE_MS,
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
      ownedAt: Date.now() - 3 * HOUR_MS,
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
    {
      checks: "green",
      ownedAt: Date.now() - 90 * MINUTE_MS,
      movedAt: null,
      head: null,
      problem: null,
      ref: "#16",
      repo: "CAMeL-Lab/camel_parser",
      review: "changes",
      state: "open",
      title: "Load the tagger's model once per process",
      url: "https://github.com/CAMeL-Lab/camel_parser/pull/16",
    },
    {
      checks: null,
      ownedAt: Date.now() - 10 * MINUTE_MS,
      movedAt: null,
      head: null,
      problem: null,
      ref: "!204",
      repo: "northwind/ledger-export",
      review: null,
      state: "draft",
      title: "Export the ledger from its kept cursor",
      url: "https://gitlab.com/northwind/ledger-export/-/merge_requests/204",
    },
  ];

  /** Two the hub has not read: one it has yet to, one it could not. On another session's tray. */
  const UNREAD: SessionPull[] = [
    {
      checks: null,
      ownedAt: Date.now() - 1 * MINUTE_MS,
      movedAt: null,
      head: null,
      problem: null,
      ref: "#17",
      repo: "CAMeL-Lab/camel_parser",
      review: null,
      state: null,
      title: "",
      url: "https://github.com/CAMeL-Lab/camel_parser/pull/17",
    },
    {
      checks: null,
      ownedAt: Date.now() - 5 * MINUTE_MS,
      movedAt: null,
      head: null,
      problem: "Not Found: this sign-in can't see CAMeL-Lab/camel_parser",
      ref: "#18",
      repo: "CAMeL-Lab/camel_parser",
      review: null,
      state: null,
      title: "",
      url: "https://github.com/CAMeL-Lab/camel_parser/pull/18",
    },
  ];

  /** The sessions whose trays hold them. */
  const TRAYS = [
    { owner: SESSIONS.working, pulls: OPEN.slice(0, 3) },
    { owner: SESSIONS.unread, pulls: OPEN.slice(3) },
    { owner: SESSIONS.long, pulls: UNREAD },
  ] as const;

  for (const tray of TRAYS) {
    const owner = rowById(tray.owner);
    if (owner) {
      patchBoardRows([{ ...owner, pulls: tray.pulls }], []);
    }
    // Open before the page loaded: their chips are simply there.
    for (const pull of tray.pulls) {
      admit(`pull:${pull.url}`, "none");
    }
  }
</script>

<script lang="ts">
  /**
   * The delegate trays holding the pull requests sessions opened
   * (fleet.ts): the real tray (DelegateTray) on its row over the real
   * composer. Each request's chip names it by its whole ref and says where
   * it stands, at a desk's width and folded behind "+N" at a phone's.
   */
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import PartFrame from "./PartFrame.svelte";

  const frame = $props.id();
  /** Each composer's draft, empty. */
  const drafts = TRAYS.map((tray) => ({
    draft: new ComposerDraft(),
    id: `parts-tray-pulls-${tray.owner}-${frame}`,
    owner: tray.owner,
  }));

  /** A press the fixture answers with nothing: sending is the conversation's. */
  const nothing = () => undefined;
</script>

<PartFrame>
  {#each drafts as { draft, id, owner } (id)}
    <div class="relative h-56 min-w-0 overflow-clip ground-here contain-layout">
      <div class="pointer-events-none absolute inset-0 z-1">
        <Composer
          agentName="Claude Code"
          {draft}
          fleet={composerFleet}
          onstop={nothing}
          onsubmit={nothing}
          showing={id}
          trayRows={[{ delegatesOf: owner, id }]}
        />
      </div>
    </div>
  {/each}
</PartFrame>
