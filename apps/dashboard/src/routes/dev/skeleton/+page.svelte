<script lang="ts">
  import cardBones from "#lib/components/ui/skeleton/bones/kit-card.bones.json";
  import frameBones from "#lib/components/ui/skeleton/bones/kit-frame.bones.json";
  import pictureBones from "#lib/components/ui/skeleton/bones/kit-picture.bones.json";
  import rowsBones from "#lib/components/ui/skeleton/bones/kit-rows.bones.json";
  import rowsEmpty from "#lib/components/ui/skeleton/bones/kit-rows.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { fleetOf } from "#lib/components/ui/skeleton/skeleton-of-live.svelte";
  import SkeletonPieces, {
    CAPTURE_SESSION,
    type PieceName,
  } from "#lib/components/ui/skeleton/skeleton-pieces.svelte";
  /**
   * The kit's skeletons as a screen holds them, drawn by the server (see
   * +page.server.ts). The query sets the room and the data:
   * `pieces` (rows,card,picture,frame: a framed page filling a box `h` px
   * tall, default 360), `grid` (the cards as a grid of `n`, the card's bones
   * drawn once per cell), `w` (a box width in px, or `fluid`),
   * `layout` (`plain`, `sidebar`: a box in a sidebar beside a main column,
   * `shrink`: a shrink-to-fit parent), `n` (the list's rows), `data`
   * (`fixture`: the capture's words, `long`: a card whose words wrap to more
   * lines), `copies` (each piece again under its own place), `delay` (ms
   * until the data lands, or `never`, to measure the wait itself),
   * `mounted` (the content stands mounted, unseen, under the bones while it
   * waits), and `flash` (the pieces mount once the page has hydrated and
   * their data lands before their first frame: nobody sees the bones, so
   * nothing is handed over).
   */
  import { page } from "$app/state";
  import { markHydrated } from "./hydrated.js";

  let { data } = $props();

  const query = page.url.searchParams;
  const PIECES = [
    "rows",
    "card",
    "picture",
    "frame",
  ] as const satisfies PieceName[];
  const BONES = {
    rows: rowsBones,
    card: cardBones,
    picture: pictureBones,
    frame: frameBones,
  };
  const tall = Number(query.get("h") ?? 360);
  const grid = query.has("grid");
  /** The cards' grid: as many columns as hold a card at 240px. */
  const CARDS = "grid grid-cols-(--card-cols) gap-space-3";
  /** Its columns: as many as hold a card at 240px. */
  const CARD_COLS = "repeat(auto-fill, minmax(calc(var(--spacing) * 60), 1fr))";
  const asked = (query.get("pieces") ?? "rows,card").split(",");
  const pieces = PIECES.filter((piece) => asked.includes(piece));
  const w = query.get("w") ?? "448";
  const layout = query.get("layout") ?? "plain";
  const n = Number(query.get("n") ?? 3);
  const copies = Array.from(
    { length: Number(query.get("copies") ?? 1) },
    (_, k) => k
  );
  const session =
    query.get("data") === "long"
      ? {
          ...CAPTURE_SESSION,
          summary:
            "Started 2 min ago by Caw on main, 3 files changed so far. Waiting on the migration check against a copy of the production database before the daemons restart.",
        }
      : CAPTURE_SESSION;

  const mounted = query.has("mounted");
  const flash = query.has("flash");
  let landed = $state(false);
  let shown = $state(!flash);
  $effect(() => {
    markHydrated();
    if (flash) {
      shown = true;
      queueMicrotask(() => {
        landed = true;
      });
      return;
    }
    data.arrives?.then(() => {
      landed = true;
    });
  });
  const width = w === "fluid" ? "100%" : `${w}px`;
  const box = layout === "shrink" ? "auto" : width;
</script>

<svelte:head><title>Skeletons</title></svelte:head>

{#snippet stack()}
  <div class="flex w-(--box) max-w-full flex-col gap-space-4" style:--box={box}>
    {#each shown ? copies : [] as copy (copy)}
      {#if grid}
        <div style:--card-cols={CARD_COLS}>
          <SkeletonOf
            label={"Loading sessions"}
            bones={cardBones}
            count={n}
            grid={CARDS}
            loading={!landed}
            place={`dev:grid:${copy}`}
            typical={{ count: n }}
          >
            <div class={CARDS}>
              {#each Array.from({ length: n }, (_, k) => k) as k (k)}
                <SkeletonPieces piece="card" {session} />
              {/each}
            </div>
          </SkeletonOf>
        </div>
      {/if}
      {#each pieces as piece (piece)}
        {#if piece === "frame"}
          <div class="h-(--frame-tall)" style:--frame-tall="{tall}px">
            <SkeletonOf
              label={"Loading page"}
              bones={frameBones}
              fill
              loading={!landed}
              {mounted}
              place={`dev:frame:${copy}`}
            >
              <SkeletonPieces piece="frame" />
            </SkeletonOf>
          </div>
        {:else}
          <SkeletonOf
            label={`Loading ${piece}`}
            bones={BONES[piece]}
            count={n}
            empty={piece === "rows" ? rowsEmpty : undefined}
            loading={!landed}
            place={`dev:${piece}:${copy}`}
            typical={piece === "rows" ? { count: n } : {}}
          >
            <SkeletonPieces machines={fleetOf(n)} {piece} {session} />
          </SkeletonOf>
        {/if}
      {/each}
    {/each}
    <footer class="type-meta text-tx-2" data-sentinel>
      Below the pieces: this line moves if they change height.
    </footer>
  </div>
{/snippet}

<div class="bg-bg p-space-4 text-tx">
  {#if layout === "sidebar"}
    <div class="flex gap-space-6">
      <aside>{@render stack()}</aside>
      <main class="flex-1">
        <h1 class="type-title">Board</h1>
        <p class="type-body">
          The main column of a wide window, beside the sidebar.
        </p>
      </main>
    </div>
  {:else if layout === "shrink"}
    <div class="inline-block">{@render stack()}</div>
  {:else}
    {@render stack()}
  {/if}
</div>
