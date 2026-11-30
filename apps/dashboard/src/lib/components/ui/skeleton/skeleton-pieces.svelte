<script lang="ts" module>
  /** A machine as a row shows it. */
  export interface PieceMachine {
    /** What it is or how it stands, in words: on screen for a kind (a key's "Primary"), said to a screen reader beside its glyph for a state. */
    badge: string;
    icon: "server" | "key" | "folder";
    meta: string;
    name: string;
    /**
     * Its state, shown as the kit's live glyph rather than a word badge
     * (the owner's pins on the board: "always prefer the visual indicators
     * rather than the badges"): at work, idle, or away (idle in the
     * caution ink).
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
      meta: "Linux · 3 sessions running",
      badge: "Live",
      icon: "server",
      state: "live",
    },
    {
      name: "build-box",
      meta: "Linux · 3 sessions running",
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

  /** A picture drawn for the fixture: a dusk-coloured gradient, as a file's preview stands. */
  export const MOCK_PICTURE = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10" preserveAspectRatio="none"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9a066"/><stop offset=".6" stop-color="#b0533a"/><stop offset="1" stop-color="#3b3355"/></linearGradient></defs><rect width="16" height="10" fill="url(#g)"/></svg>'
  )}`;

  export const CAPTURE_PAGE: PiecePage = {
    title: "Release notes preview",
    address: "build-box:5173/notes/december",
    picture: MOCK_PICTURE,
  };

  export const CAPTURE_FILE: PieceFile = {
    name: "Hub release notes",
    kind: "PNG · 1.2 MB",
    state: "Draft",
    picture: MOCK_PICTURE,
  };
</script>

<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { Row, RowList } from "#lib/components/ui/row/index.js";
  /**
   * The pieces the kit's skeletons stand for, drawn from the kit's own
   * parts with the data they are given: a list of machine rows (or its
   * empty state), a session's card, a file's picture card, and a framed
   * page, whose well takes whatever height its place gives it (its
   * `data-bones-stretch`: the skeleton's `fill`). /dev/bones
   * draws them with the capture's data for `bun run bones`; the skeleton's
   * states file draws them as the content that lands.
   */
  import { IconFolder, IconKey, IconServer } from "#lib/icons.js";

  let {
    piece,
    machines = CAPTURE_MACHINES,
    session = CAPTURE_SESSION,
    file = CAPTURE_FILE,
    page = CAPTURE_PAGE,
    stateLook = "glyph",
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
    /**
     * How a state is said: its live glyph alone, its word kept for a screen
     * reader (today's); or a badge holding the glyph and its word, every
     * badge of a list one width, the glyph and word centred in it
     * (`centred`) or the glyph on its start edge and the word centred in the
     * rest (`split`). Or each badge at its own width, the list's badges on
     * one start edge (RowList `trailStart`): every state a badge (`badges`),
     * or a filled badge only for what asks (live, needs you), idle and away
     * the same glyph and word on the same edge with no fill (`asks`).
     */
    stateLook?: "glyph" | "centred" | "split" | "badges" | "asks";
  } = $props();

  const ICON = { server: IconServer, key: IconKey, folder: IconFolder };
  /** Each state's live glyph. */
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
  /** With a filled badge only for what asks: idle and away stand bare, in the muted ink. */
  const ASKS = { ...BADGE, idle: "ghost", away: "ghost" } as const;
  const startEdge = $derived(stateLook === "badges" || stateLook === "asks");
  const evenTrail = $derived(
    stateLook === "centred" || stateLook === "split" ? stateLook : undefined
  );
</script>

{#if piece === "rows"}
  <div class="w-full rounded-lg bg-bg px-space-3 py-space-2 edge-flat">
    {#if machines.length}
      <RowList aria-label="Machines" {evenTrail} trailStart={startEdge}>
        {#each machines as machine, k (k)}
          {@const mark = ICON[machine.icon]}
          <Row data-bones-row>
            {#snippet lead()}
              <IconTile icon={mark} tone="muted" />
            {/snippet}
            <span class="line-clip type-label text-tx">{machine.name}</span>
            <span class="line-clip type-meta text-tx-2">{machine.meta}</span>
            {#snippet trail()}
              {#if machine.state && stateLook !== "glyph"}
                <Badge
                  status={GLYPH[machine.state]}
                  variant={(stateLook === "asks" ? ASKS : BADGE)[machine.state]}
                  ><span>{machine.badge}</span></Badge
                >
              {:else if machine.state}
                <span class="mark-line" data-box title={machine.badge}
                  ><LiveDot size="md" status={GLYPH[machine.state]} /><span
                    class="sr-only">{machine.badge}</span
                  ></span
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
        icon={IconServer}
        line="Pair a machine and its sessions show here."
        title="No machines yet"
      >
        {#snippet action()}
          <Button size="sm" variant="outline">Add a machine</Button>
        {/snippet}
      </EmptyState>
    {/if}
  </div>
{:else if piece === "card"}
  <div
    class="flex w-full flex-col gap-space-2 rounded-lg bg-bg p-space-4 edge-flat"
  >
    <div class="flex items-baseline-last justify-between gap-space-2">
      <span class="min-w-0 truncate type-label">{session.title}</span>
      {#if stateLook !== "glyph"}
        <Badge status="working" variant="live"
          ><span>{session.status}</span></Badge
        >
      {:else}
        <span class="mark-line self-center" data-box title={session.status}
          ><LiveDot size="md" status="working" /><span class="sr-only"
            >{session.status}</span
          ></span
        >
      {/if}
    </div>
    <p class="text-tx-2 type-body">{session.summary}</p>
    <div class="flex gap-space-2">
      <Button size="sm" variant="outline">Open</Button>
      <Button size="sm" variant="ghost">Stop</Button>
    </div>
  </div>
{:else if piece === "frame"}
  <!-- mark-line: the page's picture stands above its address, in a column -->
  <div
    class="flex h-full w-full flex-col gap-space-3 rounded-lg bg-bg p-space-3 edge-flat"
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
    class="flex w-full flex-col gap-space-4 rounded-lg bg-bg p-space-4 edge-flat"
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
