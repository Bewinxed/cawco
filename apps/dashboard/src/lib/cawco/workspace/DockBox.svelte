<script lang="ts">
  /**
   * Where a group's composer stands: over the page it writes to, as wide as
   * that page is drawn (page-anchor.ts). While a side surface slides open
   * or shut beside the page, the composer is laid out at the width the
   * page's words keep (Split `pageHold`) and cut where the page is cut, so
   * none of it ever stands over the surface. Where no page is named to it (a session not started yet,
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
