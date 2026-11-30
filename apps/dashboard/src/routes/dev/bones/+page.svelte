<script lang="ts">
  /**
   * Every piece a SkeletonOf stands for, each drawn by its fixture with mock
   * data, for `bun run bones` (scripts/bones.ts): it opens this page in a
   * headless browser under a phone and a desk viewport, and the capture
   * (capture.ts) sweeps each piece's box across every width, reading it
   * with boneyard's snapshot at its words' ink (ink-bones.ts). A piece is
   * captured under the name on its box (Piece.svelte); a list's empty state
   * as `<name>.empty`. A piece not drawn here has no bones.
   *
   * The fixtures are the files in fixtures/, one per area of the product,
   * each drawing its area's pieces: a new piece goes in its area's file.
   */
  import type { Component } from "svelte";
  import { onMount } from "svelte";
  import { installCapture } from "./capture.js";

  const fixtures = Object.entries(
    import.meta.glob<Component>("./fixtures/*.svelte", {
      eager: true,
      import: "default",
    })
  ).sort(([a], [b]) => a.localeCompare(b));

  onMount(installCapture);
</script>

<main class="flex flex-col items-start gap-space-4">
  {#each fixtures as [path, Fixture] (path)}
    <Fixture />
  {/each}
</main>
