<script lang="ts">
  /**
   * One empty with its figure, as it fills a pane (EmptyScene), its words
   * on the figure's left edge, in a pane as wide as the desk's (1084) or a
   * phone's (390).
   */
  import EmptyScene from "./empty-scene.svelte";
  import type { FigureScene } from "./scenes.js";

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

<div
  class={[
    "max-w-full rounded-lg surface-flow",
    width === "desk" ? "w-271" : "w-97.5",
  ]}
>
  <EmptyScene pad="pane" {scene} />
</div>
