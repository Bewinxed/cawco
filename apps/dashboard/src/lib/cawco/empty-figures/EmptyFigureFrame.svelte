<script lang="ts">
  /**
   * One empty with its figure, as it fills a pane: the kit's EmptyState
   * with the scene's figure as its `art`, its words on the figure's left
   * edge, in a pane as wide as the desk's (1084) or a phone's (390).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyFigure, EmptyState } from "#lib/components/ui/empty/index.js";
  import { type FigureScene, SCENES } from "./scenes";

  let {
    scene,
    width,
  }: {
    /** Which empty. */
    scene: FigureScene;
    /** The pane it fills: the desk's or a phone's. */
    width: "desk" | "phone";
  } = $props();

  const shown = $derived(SCENES[scene]);
</script>

<div
  class={[
    "max-w-full rounded-lg surface-flow",
    width === "desk" ? "w-271" : "w-97.5",
  ]}
>
  <EmptyState line={shown.line} pad="pane" title={shown.title}>
    {#snippet art()}
      <EmptyFigure svg={shown.svg} />
    {/snippet}
    {#snippet action()}
      {#if shown.act}
        <Button label={shown.act} variant="outline" />
      {/if}
    {/snippet}
  </EmptyState>
</div>
