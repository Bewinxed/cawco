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
   *
   * It stands on a keyboard whole (`data-keyboard-lifts`,
   * platform/keyboard.svelte.ts): the keys' motion is drawn on what it holds
   * by a `translate` on their clock, and the composer's foot takes its new
   * room in one step where that leaves no gap.
   *
   * It clips both axes for WebKit bug 330142 (webkit.org/b/330142): one left
   * open is a clip 2^25px long, and what is composited in it stands 2^24px
   * down it, where a float steps by 2px, so every card of the composer's
   * stack was drawn a point off the pill (iOS 27.3). WebKit fixed it on
   * 2026-11-04; once that WebKit is the oldest the product meets,
   * `overflow-x-clip` alone does.
   */
  import type { Snippet } from "svelte";
  import type { ComposerBinding } from "./composer-dock.svelte";

  const { lent, children }: { lent: ComposerBinding; children: Snippet } =
    $props();
</script>

<div
  data-slot="dock"
  class="pointer-events-none absolute inset-y-0 start-0 z-1 overflow-clip fold-flat w-page-drawn"
  inert={lent.pageAway}
  style:--page={lent.pageAnchor}
>
  <div
    class="absolute inset-y-0 start-0 w-page-held"
    data-keyboard-lifts
    style:--page-hold={lent.pageHold > 0 ? `${lent.pageHold}px` : undefined}
  >
    {@render children()}
  </div>
</div>
