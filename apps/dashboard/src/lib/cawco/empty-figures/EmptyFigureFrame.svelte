<script lang="ts">
  /**
   * One panel's empty with its figure, as its surface draws it (the kit's
   * EmptyState with its `scene`), in a pane as wide as the desk's (1084),
   * or the stage's where that is narrower, with the product's own Caw
   * beside the figure where the scene has him, held still. Its words are
   * its surface's; a press here goes nowhere.
   */
  import Caw from "#lib/cawco/home/Caw.svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import {
    EmptyState,
    type FigureScene,
  } from "#lib/components/ui/empty/index.js";
  import { CAW_IN } from "#lib/components/ui/empty/scenes.js";

  let {
    scene,
    title,
    line,
    act,
    second,
    way = "act",
    cleared = "search",
  }: {
    /** Which empty. */
    scene: FigureScene;
    /** What is missing. */
    title: string;
    /** Why, and what to do next. */
    line?: string;
    /** Its primary action's words; with `way` clear or retry, the secondary's. */
    act?: string;
    /** A secondary action's words. */
    second?: string;
    /** Its kind's way on: its own action, Clear search, or Try again. */
    way?: "act" | "clear" | "retry";
    /** What Clear lifts. */
    cleared?: "search" | "filter";
  } = $props();

  const nowhere = () => undefined;
  /** Its actions as the kit draws them: the primary first, the secondary after. */
  const first = $derived(act === undefined ? undefined : { label: act });
  const then = $derived(second === undefined ? undefined : { label: second });
  const status = $derived(CAW_IN[scene]);
</script>

{#snippet caw()}
  {#if status}
    <Caw size={80} still {status} />
  {/if}
{/snippet}

<div class="w-271 max-w-full">
  <Elevated flush look="panel">
    {#if way === "clear"}
      <EmptyState
        caw={status ? caw : undefined}
        clear={nowhere}
        {cleared}
        kind="no-results"
        {line}
        pad="pane"
        {scene}
        secondary={first ?? then}
        {title}
      />
    {:else if way === "retry"}
      <EmptyState
        caw={status ? caw : undefined}
        kind="failed"
        {line}
        pad="pane"
        retry={nowhere}
        {scene}
        secondary={first ?? then}
        {title}
      />
    {:else}
      <EmptyState
        caw={status ? caw : undefined}
        {line}
        pad="pane"
        primary={first}
        {scene}
        secondary={then}
        {title}
      />
    {/if}
  </Elevated>
</div>
