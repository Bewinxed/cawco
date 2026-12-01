<script lang="ts">
  /**
   * One of the kit's figured empties (scenes.ts), whole: the EmptyState with
   * the scene's figure as its `art`, its words, and its one action where it
   * has one. Everywhere the kit draws that empty, it draws this.
   */
  import type { ComponentProps } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import EmptyFigure from "./empty-figure.svelte";
  import EmptyState from "./empty-state.svelte";
  import { type FigureScene, SCENES } from "./scenes.js";

  let {
    scene,
    pad,
  }: {
    /** Which empty. */
    scene: FigureScene;
    /** Its side pads, as EmptyState takes them. */
    pad?: ComponentProps<typeof EmptyState>["pad"];
  } = $props();

  const shown = $derived(SCENES[scene]);
</script>

<EmptyState line={shown.line} {pad} title={shown.title}>
  {#snippet art()}
    <EmptyFigure svg={shown.svg} />
  {/snippet}
  {#snippet action()}
    {#if shown.act}
      <Button label={shown.act} variant="outline" />
    {/if}
  {/snippet}
</EmptyState>
