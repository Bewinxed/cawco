<script lang="ts" module>
  import type { PieceMachine } from "./skeleton-pieces.svelte";

  /** The machines a fleet's list shows, in the order they joined. */
  const FLEET: PieceMachine[] = [
    {
      name: "build-box",
      meta: "Linux · 3 sessions running",
      badge: "Live",
      icon: "server",
      state: "live",
    },
    {
      name: "studio-mac",
      meta: "macOS · idle since 14:02",
      badge: "Asleep",
      icon: "server",
      state: "idle",
    },
    {
      name: "kestrel",
      meta: "Linux · away since Monday",
      badge: "Away",
      icon: "server",
      state: "away",
    },
    {
      name: "Anthropic API key",
      meta: "Used by 3 harnesses",
      badge: "Primary",
      icon: "key",
    },
    {
      name: "nixbox",
      meta: "NixOS · 1 session running",
      badge: "Live",
      icon: "server",
      state: "live",
    },
    {
      name: "Workspace directory",
      meta: "~/code, 14 projects",
      badge: "Shared",
      icon: "folder",
    },
  ];

  /** `count` machines from the fleet, numbered once it runs out. */
  export function fleetOf(count: number): PieceMachine[] {
    return Array.from({ length: count }, (_, k) =>
      FLEET.slice(k % FLEET.length, (k % FLEET.length) + 1).map((machine) =>
        k < FLEET.length
          ? machine
          : {
              ...machine,
              name: `${machine.name}-${Math.floor(k / FLEET.length) + 1}`,
            }
      )
    ).flat();
  }
</script>

<script lang="ts">
  import cardBones from "./bones/kit-card.bones.json";
  import frameBones from "./bones/kit-frame.bones.json";
  import pictureBones from "./bones/kit-picture.bones.json";
  import rowsBones from "./bones/kit-rows.bones.json";
  import rowsEmpty from "./bones/kit-rows.empty.bones.json";
  import { setSkeletonShapes } from "./shape.js";
  /**
   * The kit's SkeletonOf as a screen holds it: a piece waiting for its data
   * in the shape this place last showed, then handing over to the piece as
   * it lands. The last-seen shape stands where the screen's server would
   * hand it (setSkeletonShapes): the list's row count, and the card's lines
   * as captured, since its words are the capture's own length.
   *
   * The framed page stands in a box `tall` px high, its skeleton filling it
   * (`fill`): its well takes the room the box gives. `grid` draws session
   * cards as a grid of `rows` items, laid out by the cards' own grid
   * classes, each copy of the captured card picking its layer from its
   * cell's width.
   */
  import SkeletonOf from "./skeleton-of.svelte";
  import SkeletonPieces, {
    CAPTURE_FILE,
    CAPTURE_SESSION,
    type PieceName,
  } from "./skeleton-pieces.svelte";

  let {
    piece,
    rows = 3,
    loading = true,
    tall = 360,
    grid = false,
    again = 0,
  }: {
    /** What waits: the list of machines, a session's card, a file's picture card, or a framed page. */
    piece: PieceName;
    /** How many machines (or cards in a grid) it held when it was last seen, and holds when it lands. */
    rows?: number;
    /** The data is still coming. */
    loading?: boolean;
    /** The framed page's box's height, px. */
    tall?: number;
    /** Session cards as a grid of `rows`. */
    grid?: boolean;
    /** Counts presses on Start again: the piece waits from its first frame once more. */
    again?: number;
  } = $props();

  const BONES = {
    rows: rowsBones,
    card: cardBones,
    picture: pictureBones,
    frame: frameBones,
  };
  /** The cards' own grid: as many columns as hold a card at 240px. */
  const CARDS = "grid grid-cols-(--card-cols) gap-space-3";
  /** Its columns: as many as hold a card at 240px. */
  const CARD_COLS = "repeat(auto-fill, minmax(calc(var(--spacing) * 60), 1fr))";

  const place = $derived(`kit:${piece}${grid ? ":grid" : ""}`);
  setSkeletonShapes(() =>
    piece === "rows" || grid ? { [place]: { count: rows } } : {}
  );
</script>

{#if grid}
  <div class="w-full" style:--card-cols={CARD_COLS}>
    {#key again}
      <SkeletonOf
        label={"Loading sessions"}
        bones={BONES[piece]}
        count={rows}
        grid={CARDS}
        {loading}
        {place}
      >
        <div class={CARDS}>
          {#each Array.from({ length: rows }, (_, k) => k) as k (k)}
            <SkeletonPieces {piece} session={CAPTURE_SESSION} />
          {/each}
        </div>
      </SkeletonOf>
    {/key}
  </div>
{:else if piece === "frame"}
  <div class="h-(--frame-tall) w-sm max-w-full" style:--frame-tall="{tall}px">
    {#key again}
      <SkeletonOf
        label={"Loading page"}
        bones={BONES.frame}
        fill
        {loading}
        {place}
      >
        <SkeletonPieces piece="frame" />
      </SkeletonOf>
    {/key}
  </div>
{:else}
  <div class="w-sm max-w-full">
    {#key again}
      <SkeletonOf
        label={`Loading ${piece}`}
        bones={BONES[piece]}
        count={rows}
        empty={piece === "rows" ? rowsEmpty : undefined}
        {loading}
        {place}
      >
        <SkeletonPieces
          file={CAPTURE_FILE}
          machines={fleetOf(rows)}
          {piece}
          session={CAPTURE_SESSION}
        />
      </SkeletonOf>
    {/key}
  </div>
{/if}
