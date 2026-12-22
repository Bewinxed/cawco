<script lang="ts">
  /**
   * Where a group's composer stands: over the page it writes to, as wide as
   * that page is laid out (page-anchor.ts). A side surface opening, shutting
   * or taking the whole pane passes over it as over the page (Split `trip`),
   * and while it has the whole pane the composer keeps the page's width
   * (`pageHold`), cut to nothing with it. Where no page is named to it (a session not started yet,
   * one that cannot be read) it is as wide as the group.
   *
   * It runs from the group's top to its foot and lets every touch outside
   * the composer through to the transcript, above the panes and under a
   * drop preview.
   */
  import type { Snippet } from "svelte";
  import type { ComposerBinding } from "./composer-dock.svelte";

  const { lent, children }: { lent: ComposerBinding; children: Snippet } =
    $props();
</script>

<div
  data-slot="dock"
  class="pointer-events-none absolute inset-y-0 start-0 z-1 overflow-x-clip w-page-drawn"
  inert={lent.pageAway}
  style:--page={lent.pageAnchor}
>
  <div
    class="absolute inset-y-0 start-0 w-page-held"
    style:--page-hold={lent.pageHold > 0 ? `${lent.pageHold}px` : undefined}
  >
    {@render children()}
  </div>
</div>
