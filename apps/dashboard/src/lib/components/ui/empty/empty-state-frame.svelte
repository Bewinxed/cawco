<script lang="ts">
  /**
   * The kit's EmptyState in a frame of its own (its states file's): its
   * mark, its title, its why and its one way on, as the fleet's empty
   * lists compose it.
   */
  import type { Component } from "svelte";
  import EmptyState from "./empty-state.svelte";

  let {
    icon,
    title,
    line,
    act,
    inline = false,
  }: {
    /** Its mark. */
    icon: Component;
    /** What is missing. */
    title: string;
    /** Why, and what to do. */
    line?: string;
    /** Its one action's words; none draws no action. */
    act?: string;
    /** One line in a strip's room. */
    inline?: boolean;
  } = $props();
</script>

<div class="w-sm max-w-full">
  <EmptyState
    {icon}
    {...inline ? { inline: true as const } : { line }}
    primary={act === undefined ? undefined : { label: act }}
    {title}
  />
</div>
