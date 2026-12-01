<script lang="ts">
  /**
   * One of the kit's figured empties (scenes.ts), whole: the EmptyState with
   * the scene's figure as its `art`, its words, and its one action where it
   * has one. Everywhere the kit draws that empty, it draws this. Where the
   * scene has Caw, the caller's `caw` draws the product's own Caw in the
   * scene's status, standing beside the figure on its ground line (the kit
   * holds no Caw of its own: CawEmptyBoard's `seat` is the same hand-off).
   */
  import type { CawStatus } from "@cawco/core/project-conversation";
  import type { ComponentProps, Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import EmptyFigure from "./empty-figure.svelte";
  import EmptyState from "./empty-state.svelte";
  import { type FigureScene, SCENES } from "./scenes.js";

  let {
    scene,
    pad,
    caw,
  }: {
    /** Which empty. */
    scene: FigureScene;
    /** Its side pads, as EmptyState takes them. */
    pad?: ComponentProps<typeof EmptyState>["pad"];
    /** The product's Caw in a status, for a scene that has him. */
    caw?: Snippet<[CawStatus]>;
  } = $props();

  const shown = $derived(SCENES[scene]);
</script>

<EmptyState line={shown.line} {pad} title={shown.title}>
  {#snippet art()}
    {#if shown.caw && caw}
      <div class="flex max-w-full items-end gap-space-2">
        <div class="min-w-0"><EmptyFigure svg={shown.svg} /></div>
        <div class="flex-none">{@render caw(shown.caw)}</div>
      </div>
    {:else}
      <EmptyFigure svg={shown.svg} />
    {/if}
  {/snippet}
  {#snippet action()}
    {#if shown.act}
      <Button label={shown.act} variant="outline" />
    {/if}
  {/snippet}
</EmptyState>
