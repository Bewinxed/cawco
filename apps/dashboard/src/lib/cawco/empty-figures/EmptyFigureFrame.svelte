<script lang="ts">
  /**
   * One empty with its figure, as it fills a pane (the kit's EmptyScene),
   * its words on the figure's left edge, in a pane as wide as the desk's
   * (1084) or a phone's (390), with the product's own Caw beside the figure
   * where the scene has him, held still.
   */
  import Caw from "#lib/cawco/home/Caw.svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import {
    EmptyScene,
    type FigureScene,
  } from "#lib/components/ui/empty/index.js";

  let {
    scene,
    width,
  }: {
    /** Which empty. */
    scene: FigureScene;
    /** The pane it fills: the desk's or a phone's. */
    width: "desk" | "phone";
  } = $props();
</script>

<div class={["max-w-full", width === "desk" ? "w-271" : "w-97.5"]}>
  <Elevated flush look="panel">
    <EmptyScene pad="pane" {scene}>
      {#snippet caw(status)}
        <Caw size={88} still {status} />
      {/snippet}
    </EmptyScene>
  </Elevated>
</div>
