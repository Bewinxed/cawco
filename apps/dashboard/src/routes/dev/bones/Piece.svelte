<script lang="ts">
  /**
   * One piece on /dev/bones: its box, which the capture sweeps across every
   * width, holding the piece drawn by its fixture. The bones are written
   * under `name` (`<name>.bones.json`, the name in it), which its screen
   * imports and hands its SkeletonOf as `bones`; a list's empty state is
   * captured as `<name>.empty`, handed over as `empty`.
   *
   * The fixture marks what the skeleton needs to know of the piece:
   *
   * - a list draws two rows alike, each marked `data-bones-row`: its
   *   skeleton repeats the first;
   * - a piece whose height its place sets (an embedded page's frame, a
   *   remote browser's view, a well as tall as what it will hold) marks the
   *   one part that takes the extra height `data-bones-stretch`: under
   *   SkeletonOf's `fill`, what stands below it moves down and what spans it
   *   grows;
   * - one item of a grid (a member card, a masonry's card) is drawn alone,
   *   from its own narrowest width (`narrowest`); SkeletonOf's `grid` lays
   *   its copies out in the screen's own grid classes.
   *
   * `narrowest` lowers or raises the narrowest box it is drawn in from the
   * script's 240px (a rail as narrow as 216px, a card as narrow as 148px).
   * `settle` reads it at each width only once the layout its observers
   * write a frame after a width change has landed (a masonry whose lanes a
   * frameObserver counts from its width); every other piece is read the
   * moment its width is set.
   *
   * With `pieces=a,b` in the page's address only those pieces are drawn
   * (`bun run bones` opens a page a piece this way, so each is read on a
   * page that holds it alone, in view from the first frame).
   *
   * With `?compare` in the page's address (and `pieces=a,b` to narrow it),
   * each piece stands beside its own skeleton instead, both in boxes of the
   * column's width, the skeleton over an unseen copy of the piece so a
   * filling piece takes the piece's height: a reader judges each skeleton
   * against what lands in its place, at any viewport width. The two share
   * one track the column's width (`grid-cols-1`, `minmax(0, 1fr)`), as the
   * piece stands in its own side: an auto track would widen to the piece's
   * least width where the piece's side clips it.
   */
  import type { Snippet } from "svelte";
  import type { PieceBones } from "#lib/components/ui/skeleton/bones/draw.js";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { page } from "$app/state";

  /** Every piece's bones, by name: this bench alone reads them all. */
  const BONES = Object.fromEntries(
    Object.values(
      import.meta.glob<PieceBones>(
        "../../../lib/components/ui/skeleton/bones/*.bones.json",
        { eager: true, import: "default" }
      )
    ).map((piece) => [piece.name, piece])
  );

  let {
    name,
    narrowest,
    settle = false,
    children,
  }: {
    name: string;
    /** The narrowest box it is drawn in, px; the script's where none. */
    narrowest?: number;
    /** Its layout lands a frame after its width changes. */
    settle?: boolean;
    children: Snippet;
  } = $props();

  const query = page.url.searchParams;
  const comparing = query.has("compare");
  const asked = query.get("pieces")?.split(",");
  const shown = $derived(!asked || asked.includes(name));
  const bones = $derived(BONES[name]);
  /** A piece whose height its place sets: its skeleton fills the piece's box. */
  const stretches = $derived(
    bones?.sets.some((set) =>
      Object.values(set.breakpoints).some((capture) => capture.stretch)
    ) ?? false
  );
</script>

{#if comparing}
  {#if shown && bones}
    <section class="flex w-full flex-col gap-items" data-compare={name}>
      <h2 class="m-0 type-label">{name}</h2>
      <div
        class="grid w-full grid-cols-2 items-start gap-groups max-phone:grid-cols-1"
      >
        <div class="min-w-0" data-compare-side="loaded">
          {@render children()}
        </div>
        <div class="grid min-w-0 grid-cols-1" data-compare-side="skeleton">
          <div class="invisible col-start-1 row-start-1" aria-hidden="true">
            {@render children()}
          </div>
          <div class="col-start-1 row-start-1">
            <SkeletonOf
              label={`Loading ${name}`}
              {bones}
              fill={stretches}
              loading
              place={`dev:compare:${name}`}
              typical={{ count: 2 }}
            />
          </div>
        </div>
      </div>
    </section>
  {/if}
{:else if shown}
  <div
    data-bones-narrowest={narrowest}
    data-bones-piece={name}
    data-bones-settle={settle ? "" : undefined}
  >
    <div>{@render children()}</div>
  </div>
{/if}
