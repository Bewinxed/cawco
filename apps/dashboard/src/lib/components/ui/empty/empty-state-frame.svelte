<script lang="ts">
  /**
   * The kit's EmptyState in a frame of its own (its states file's): its
   * mark or its figure, its title, its why and its one way on, as the
   * fleet's empties compose them. A panel's empty (`scene`) stands in a
   * pane as wide as the desk's, so the frame shows how the kit places it.
   */
  import type { Component } from "svelte";
  import EmptyState from "./empty-state.svelte";
  import type { FigureScene } from "./scenes.js";

  let {
    icon,
    scene,
    title,
    line,
    act,
    inline = false,
  }: {
    /** Its mark, in a section or a strip. */
    icon?: Component;
    /** Its figure, filling a panel. */
    scene?: FigureScene;
    /** What is missing. */
    title: string;
    /** Why, and what to do. */
    line?: string;
    /** Its one action's words; none draws no action. */
    act?: string;
    /** One line in a strip's room. */
    inline?: boolean;
  } = $props();

  const primary = $derived(act === undefined ? undefined : { label: act });
</script>

{#if scene}
  <div class="h-120 w-271 max-w-full bg-bg-2">
    <EmptyState {line} pad="pane" {primary} {scene} {title} />
  </div>
{:else if icon}
  <div class="w-sm max-w-full">
    <EmptyState
      {icon}
      {...inline ? { inline: true as const } : { line }}
      {primary}
      {title}
    />
  </div>
{/if}
