<script lang="ts">
  /**
   * The one peek sheet, in the wide layout only (peek.svelte.ts): a phone
   * opens a session, it does not peek. On an iPad's touch screen it rises
   * from the bottom, as a tab's details do; with a fine pointer it comes in
   * from the right, `c-peek-sheet-w` wide, beside the home it was opened
   * from, the page giving it that room (`peekBeside`). Open in the pane
   * dives.
   */
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { afterNavigate } from "$app/navigation";
  import PeekPane from "../PeekPane.svelte";
  import { closePeek, peek, peekable, peekRises } from "./peek.svelte";

  // The window narrowed into the phone's layout, where there is no peek.
  $effect(() => {
    if (!peekable()) {
      closePeek();
    }
  });

  // A peek belongs to the place it was opened from. Leaving that place puts
  // it away, whichever control did the leaving: its own Open, a rail row, the
  // browser's back.
  afterNavigate(({ from, to }) => {
    if (from && to && from.url.pathname !== to.url.pathname) {
      closePeek();
    }
  });

  // The sheet is made the first time a peek opens, and kept from then on so
  // it closes on its own curve. vaul's Root reads the window's scroll as it
  // mounts (usePositionFixed), which laid the whole page out in the middle
  // of a session page's hydration (35ms at 1x); the kit's Root opens a sheet
  // made already open as a click would (root-open).
  let opened = $state(false);
  $effect(() => {
    if (peek.open) {
      opened = true;
    }
  });
</script>

<!-- With a fine pointer the peek stands beside the home and holds nothing
     (DESIGN.md, The Open Page Rule): no scrim, no focus trap, and a press on
     the page lands there while the peek waits (vaul lets a press outside a
     sheet that is not modal through); Close, Esc or leaving the place put it
     away. An iPad's touch screen keeps the drawer's recipe. -->
{#if peek.open || opened}
  <Drawer.Root
    direction={peekRises() ? "bottom" : "right"}
    modal={peekRises()}
    onOpenChange={(open) => {
      peek.open = open;
    }}
    open={peek.open}
  >
    <!-- The peek holds its size from the first frame: it opens on "Reading…" and
       the tail arrives into a sheet already its height, instead of the sheet
       growing under the reader as the transcript lands. Its pane's bar is
       the sheet's one bar, Close included (`ownHead`); the name here is
       read out. -->
    <Drawer.Content
      data-peek-sheet
      height="cap"
      modal={peekRises()}
      pad="sheet-safe-bottom"
      style="--drawer-max-height: 80dvh"
      ownHead
      title="Peek"
      trapFocus={peekRises()}
      width="peek"
    >
      <Drawer.Description visible={false}
        >The tail of one session. Open dives into it; closing keeps your place.</Drawer.Description
      >
      {#if peek.target}
        <PeekPane onclose={closePeek} target={peek.target} />
      {/if}
    </Drawer.Content>
  </Drawer.Root>
{/if}
