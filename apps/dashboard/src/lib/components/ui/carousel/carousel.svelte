<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";
  import type { Place } from "./place.svelte.js";

  /**
   * A carousel: its slides side by side in a scroller, a stop each
   * (design.css `carousel`, `carousel-stop`), where `place` says which is
   * in view and moves it (place.svelte.ts). Its controls are the caller's,
   * read from `place`.
   */
  let {
    place,
    class: className,
    children,
    ...restProps
  }: HTMLAttributes<HTMLDivElement> & { place: Place } = $props();
</script>

<!-- biome-ignore lint/a11y/useSemanticElements: a <section> would be a landmark of the page for every slideshow in a reply; the region is the APG carousel's own, named by its caller. -->
<div
  aria-roledescription="carousel"
  class={cn("carousel fold-flat", className)}
  data-slot="carousel"
  role="region"
  {@attach place.scroller}
  {...restProps}
>
  <div class="flex gap-items" data-slot="carousel-track">
    {@render children?.()}
  </div>
  {#each { length: place.count } as _, at (at)}
    <div aria-hidden="true" class="carousel-stop" style:--at={at}></div>
  {/each}
</div>
