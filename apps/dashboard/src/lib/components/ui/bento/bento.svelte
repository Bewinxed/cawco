<script lang="ts">
  /**
   * Cards of mixed heights in lanes, each standing under the one before it
   * in the shortest lane (CSS Grid Lanes, `display: grid-lanes`: design.css
   * `bento`), in their order, a gap token apart every way; the polyfill
   * lays them out where the browser has no grid lanes (lanes.ts). The
   * lanes are as many as the box's width takes at an ask card's width
   * (`--spacing-ask-card`), sharing what is left; a box narrower than one
   * card is one lane its own width. An item marked
   * `data-wide` (a card that shows pictures side by side) spans two lanes
   * once there are two. A bento stands inside another's item as its own
   * lanes (Home: a project's cards inside its group).
   */
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";
  import { bentoLanes } from "./lanes.js";

  let {
    class: className,
    children,
    ...rest
  }: HTMLAttributes<HTMLDivElement> & { children: Snippet } = $props();
</script>

<div
  class={cn("bento", className)}
  data-slot="bento"
  {...rest}
  {@attach bentoLanes}
>
  {@render children()}
</div>
