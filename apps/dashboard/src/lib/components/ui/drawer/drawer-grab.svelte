<script lang="ts">
  /**
   * The grabber of a sheet that fills a host of its own (`hosted`: the
   * preview's, a thread's), over the content the sheet holds from its top: a
   * finger or a mouse drags the sheet by it (Drawer.Content
   * `handle={GRAB}`), and a press steps it to its next stop (Apple HIG,
   * Sheets: a tap on the grabber cycles its detents).
   */
  import { sideWords } from "@cawco/core/words/side";
  import { grabberVariants } from "./drawer-content.svelte";

  let {
    more,
    onpress,
    onpointerdown,
  }: {
    /** A press shows more of the sheet, or less. */
    more: boolean;
    onpress: () => void;
    onpointerdown?: () => void;
  } = $props();
</script>

<button
  type="button"
  aria-label={sideWords.step(more)}
  class={grabberVariants({
    class:
      "hitbox pointer-coarse:hitbox:touch-area absolute inset-x-0 top-inside z-3 my-0 touch-none bg-ui-2",
  })}
  data-sheet-grab
  onclick={onpress}
  {onpointerdown}
></button>
