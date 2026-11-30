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
   */
  import type { Snippet } from "svelte";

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
</script>

<div
  data-bones-narrowest={narrowest}
  data-bones-piece={name}
  data-bones-settle={settle ? "" : undefined}
>
  <div>{@render children()}</div>
</div>
