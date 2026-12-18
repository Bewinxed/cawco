<script lang="ts">
  /**
   * A root of the surface ladder of its own, the session pane's
   * (tokens.css `.level-pane`, theme.css: "level 0 is the page's root and
   * the session pane a root of its own"), on its own ground, laid out as a
   * leaf's column. It is the one place a level is named
   * (house/no-level-by-hand); every piece in it takes its level from where
   * it stands. The workspace's leaf (PaneLeaf) is one, and so is every
   * frame that stands a pane's contents on their own.
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { PANE_LEVEL } from "./pane-level";

  let {
    ref = $bindable(null),
    as = "div",
    class: className,
    children,
    ...rest
  }: WithElementRef<HTMLAttributes<HTMLElement>> & {
    /** The element it is written as: the leaf's `section`, a frame's `div`. */
    as?: "div" | "section";
    children?: Snippet;
  } = $props();
</script>

<svelte:element
  this={as}
  bind:this={ref}
  class={cn(
    `@container/leaf ${PANE_LEVEL} relative flex min-h-0 min-w-0 flex-auto flex-col overflow-hidden fold-flat ground-here`,
    className
  )}
  {...rest}>{@render children?.()}</svelte:element
>
