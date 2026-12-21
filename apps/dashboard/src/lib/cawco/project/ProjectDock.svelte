<script lang="ts">
  /**
   * A project's page and Caw's panel docked beside it (CawFloat, `dock`):
   * beside the page where it has the room for both, under it where it has
   * not; the page yields the panel its room, so it never covers a column or
   * the head. On a phone the panel is the bottom sheet, and the page keeps
   * it all.
   *
   * The side column (`@phone`) stands from the width where one board
   * column and the pane's padding leave the panel a phone's composer width:
   * the panel at its full width where that fits, narrower down to there, so
   * a project in a desk's split keeps its board beside him. Where the page
   * has no room beside it: a row of its own under the page, at most half
   * the height. Both from 640px: under it the panel is the sheet, so a
   * phone's page keeps its whole width. On his Preview tab
   * (`preview`, CawLead `tab`) the panel widens for what he shows: its
   * column takes two conversations' widths while a board column still
   * stands beside it, its row three quarters of the height. It slides in
   * from its side, out the way it came and to its Preview width, the page
   * laid out once each time; with less motion it lands at once.
   */
  import type { Snippet } from "svelte";

  let {
    docked,
    preview,
    page,
    dock,
  }: {
    /** His panel is open and docked (not a phone's sheet). */
    docked: boolean;
    /** His panel is on Preview: it widens. */
    preview: boolean;
    page: Snippet;
    /** Caw's panel (CawFloat), which places itself in the dock's area. */
    dock: Snippet;
  } = $props();
</script>

<!-- The frame is a size container from 640px: the page and the panel are laid
     out at the size they land at, read off it (design.css `caw-dock`). -->
<div
  class="@container phone:@container-size flex h-full min-h-0 min-w-0 flex-1 flex-col"
>
  <div
    class="caw-dock min-h-0 flex-1 phone:fold-flat"
    data-caw-open={docked || undefined}
    data-caw-preview={preview || undefined}
  >
    <div class="grid-area-page flex min-h-0 min-w-0 flex-col">
      <div class="caw-dock-page flex min-h-0 min-w-0 flex-col">
        {@render page()}
      </div>
    </div>
    {@render dock()}
  </div>
</div>
