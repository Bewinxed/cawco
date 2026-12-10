<script lang="ts" module>
  import fixturePage from "./fixture-page.png";
  /** A machine as a row shows it. */
  export interface PieceMachine {
    /** What it is or how it stands, in words: its badge's words, beside its state's glyph for a state. */
    badge: string;
    icon: "server" | "key" | "folder";
    /** The facts under its name, each its own element (ui/facts). */
    meta: readonly string[];
    name: string;
    /**
     * Its state, as a badge holding the state's live glyph and its words at
     * the badge's own width, on the row's end edge (the owner's pick on the
     * row state, 2026-11-30: "stick with right aligned"): at work, idle,
     * away or needing you.
     */
    state?: "live" | "idle" | "away" | "needs";
  }

  /** A session as its card shows it. */
  export interface PieceSession {
    status: string;
    summary: string;
    title: string;
  }

  /** A file as its picture card shows it. */
  export interface PieceFile {
    kind: string;
    name: string;
    picture: string;
    state: string;
  }

  /** A page as its frame shows it. */
  export interface PiecePage {
    address: string;
    picture: string;
    title: string;
  }

  /** The pieces the kit's skeletons are captured from and stand for. */
  export type PieceName = "rows" | "card" | "picture" | "frame";

  /** Two of the same row: a list is captured with two, its skeleton one row repeated. */
  export const CAPTURE_MACHINES: PieceMachine[] = [
    {
      name: "build-box",
      meta: ["Linux", "3 sessions running"],
      badge: "Live",
      icon: "server",
      state: "live",
    },
    {
      name: "build-box",
      meta: ["Linux", "3 sessions running"],
      badge: "Live",
      icon: "server",
      state: "live",
    },
  ];

  export const CAPTURE_SESSION: PieceSession = {
    title: "Deploy the hub to build-box",
    status: "Working",
    summary: "Started 2 min ago by Caw on main, 3 files changed so far.",
  };

  /**
   * A page's picture for the fixture: a real CawCo surface, the board's
   * transcript as it draws in light (the owner's pin 37: the gradient that
   * stood here "is also out of place in the design system").
   */
  export const MOCK_PICTURE = fixturePage;

  export const CAPTURE_PAGE: PiecePage = {
    title: "Release notes preview",
    address: "build-box:5173/notes/december",
    picture: MOCK_PICTURE,
  };

  export const CAPTURE_FILE: PieceFile = {
    name: "Hub release notes",
    kind: "PNG image, 1.2 MB",
    state: "Draft",
    picture: MOCK_PICTURE,
  };
</script>

<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  import { connectWords } from "@cawco/core/words/connect";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import {
    Button,
    claimPrimary,
    PrimarySurface,
  } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Row, RowList } from "#lib/components/ui/row/index.js";
  /**
   * The pieces the kit's skeletons stand for, drawn from the kit's own
   * parts with the data they are given: a list of machine rows (or the
   * kit's empty fleet, the machines figure), a session's card, a file's picture card, and a framed
   * page, whose well takes whatever height its place gives it (its
   * `data-bones-stretch`: the skeleton's `fill`). /dev/bones
   * draws them with the capture's data for `bun run bones`; the skeleton's
   * states file draws them as the content that lands.
   */
  import { IconFolder, IconKey, IconServer } from "#lib/icons.js";

  const primary = claimPrimary();

  let {
    piece,
    machines = CAPTURE_MACHINES,
    session = CAPTURE_SESSION,
    file = CAPTURE_FILE,
    page = CAPTURE_PAGE,
  }: {
    /** Which piece. */
    piece: PieceName;
    /** The list's rows; none draws its empty state. */
    machines?: PieceMachine[];
    /** The card's session. */
    session?: PieceSession;
    /** The picture card's file. */
    file?: PieceFile;
    /** The framed page. */
    page?: PiecePage;
  } = $props();

  const ICON = { server: IconServer, key: IconKey, folder: IconFolder };
  /** Each state's live glyph, as its badge draws it. */
  const GLYPH = {
    live: "working",
    idle: "idle",
    away: "away",
    needs: "needs",
  } as const;
  /** Each state's badge, as a badge says it. */
  const BADGE = {
    live: "live",
    idle: "secondary",
    away: "secondary",
    needs: "attn",
  } as const;
</script>

{#if piece === "rows"}
  <div class="w-full rounded-lg ground-here px-space-3 py-space-2 edge-flat">
    {#if machines.length}
      <RowList aria-label="Machines">
        {#each machines as machine, k (k)}
          {@const mark = ICON[machine.icon]}
          <Row data-bones-row>
            {#snippet lead()}
              <IconTile icon={mark} tone="muted" />
            {/snippet}
            <span class="line-clip type-label text-tx">{machine.name}</span>
            <Facts class="min-w-0" facts={machine.meta} line="one" />
            {#snippet trail()}
              {#if machine.state}
                <Badge
                  status={GLYPH[machine.state]}
                  variant={BADGE[machine.state]}
                  ><span>{machine.badge}</span></Badge
                >
              {:else}
                <Badge variant="secondary"><span>{machine.badge}</span></Badge>
              {/if}
            {/snippet}
          </Row>
        {/each}
      </RowList>
    {:else}
      <EmptyState
        line={connectWords.noMachinesLine}
        scene="machines"
        primary={{ label: connectWords.addMachine }}
        title={commonWords.noMachines}
      />
    {/if}
  </div>
{:else if piece === "card"}
  <div
    class="flex w-full flex-col gap-space-2 rounded-lg ground-here p-space-4 edge-flat"
  >
    <div class="flex items-baseline-last justify-between gap-space-2">
      <span class="min-w-0 truncate type-label">{session.title}</span>
      <Badge status="working" variant="live"
        ><span>{session.status}</span></Badge
      >
    </div>
    <p class="text-tx-2 type-body">{session.summary}</p>
    <div class="flex gap-space-2">
      <!-- Open is the card's one primary act, the card a surface of its
           own among the cards of its grid; Stop ends a running session,
           the neutral button in red ink (DESIGN.md: a destructive button is
           never filled; the owner's pins 38 and 39). -->
      <PrimarySurface>
        <Button seat={primary} size="sm">Open</Button>
      </PrimarySurface>
      <Button size="sm" variant="destructive">Stop</Button>
    </div>
  </div>
{:else if piece === "frame"}
  <!-- mark-line: the page's picture stands above its address, in a column -->
  <div
    class="flex h-full w-full flex-col gap-space-3 rounded-lg ground-here p-space-3 edge-flat"
  >
    <div class="mark-line flex items-center justify-between gap-space-2">
      <span
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-label"
        >{page.title}</span
      >
      <span class="mark-line" data-box title="Live"
        ><LiveDot size="md" status="working" /><span class="sr-only">Live</span
        ></span
      >
    </div>
    <div
      class="relative min-h-40 flex-auto overflow-hidden rounded-sm"
      data-bones-stretch
    >
      <img
        class="absolute inset-0 size-full object-cover"
        alt={page.title}
        src={page.picture}
      />
    </div>
    <span class="truncate type-meta text-tx-2">{page.address}</span>
  </div>
{:else}
  <div
    class="flex w-full flex-col gap-space-4 rounded-lg ground-here p-space-4 edge-flat"
  >
    <img
      class="aspect-16/10 w-full rounded-sm object-cover"
      alt={file.name}
      src={file.picture}
    />
    <div class="flex items-start justify-between gap-space-2">
      <div class="flex min-w-0 flex-col">
        <span class="truncate type-label text-tx">{file.name}</span>
        <span class="truncate type-meta text-tx-2">{file.kind}</span>
      </div>
      <Badge variant="secondary"><span>{file.state}</span></Badge>
    </div>
  </div>
{/if}
