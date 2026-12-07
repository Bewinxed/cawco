<script lang="ts" module>
  import type { SessionPull } from "@cawco/core/session-pulls";
  import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
  import { patchBoardRows, rowById } from "#lib/cawco/stores/board.svelte.js";
  import { admit } from "#lib/cawco/transcript/tray.svelte.js";
  import { SESSIONS, seedParts } from "./fleet";

  // The parts' fleet, once a page (fleet.ts).
  seedParts();

  /**
   * The pull requests the working session opened and owns, as the hub reads
   * them: a short ref, a long one, one whose checks failed, and a draft. On
   * a session of their own, so the delegates' tray (tray-part.svelte), on
   * the same page, stays as it is.
   */
  const PULLS: SessionPull[] = [
    {
      checks: "green",
      ownedAt: Date.now() - 2 * HOUR_MS,
      problem: null,
      ref: "#1067",
      repo: "inokawa/virtua",
      state: "open",
      title: "Keep momentum when a scroll starts before the last one's end",
      url: "https://github.com/inokawa/virtua/pull/1067",
    },
    {
      checks: "pending",
      ownedAt: Date.now() - 40 * MINUTE_MS,
      problem: null,
      ref: "#12561",
      repo: "excalidraw/excalidraw",
      state: "open",
      title: "Keep a frame's children when it is pasted into another scene",
      url: "https://github.com/excalidraw/excalidraw/pull/12561",
    },
    {
      checks: "red",
      ownedAt: Date.now() - 25 * MINUTE_MS,
      problem: null,
      ref: "#48",
      repo: "auvred/golar",
      state: "open",
      title: "Share one parse of each non-plugin file across programs",
      url: "https://github.com/auvred/golar/pull/48",
    },
    {
      checks: null,
      ownedAt: Date.now() - 10 * MINUTE_MS,
      problem: null,
      ref: "!204",
      repo: "northwind/ledger-export",
      state: "draft",
      title: "Export the ledger from its kept cursor",
      url: "https://gitlab.com/northwind/ledger-export/-/merge_requests/204",
    },
  ];

  const owner = rowById(SESSIONS.working);
  if (owner) {
    patchBoardRows([{ ...owner, pulls: PULLS }], []);
  }
  // Open before the page loaded: their chips are simply there.
  for (const pull of PULLS) {
    admit(`pull:${pull.url}`, "none");
  }
</script>

<script lang="ts">
  /**
   * The delegate tray holding the pull requests the working session opened
   * (fleet.ts): the real tray (DelegateTray) on its row over the real
   * composer, light beside dark. Each request's chip names it
   * by its whole ref, at a desk's width and folded behind "+N" at a phone's.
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
          showing={`parts-tray-pulls-${frame}-${scheme}`}
          trayRows={[
            {
              delegatesOf: SESSIONS.working,
              id: `parts-tray-pulls-${frame}-${scheme}`,
            },
          ]}
        />
      </div>
    </div>
  {/snippet}
</SchemePair>
