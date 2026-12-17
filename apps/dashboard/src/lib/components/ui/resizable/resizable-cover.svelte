<script lang="ts">
  /**
   * What covers the page for the length of a resize drag, a divider's
   * (ResizableHandle) or the sidebar grip's (Shell): one box of its own,
   * which shows the resize cursor wherever the pointer goes and takes every
   * move before a frame (a preview's) or a row's hover can. Written as a
   * page-wide `*{cursor}` rule and `pointer-events: none` on both panes
   * instead (paneforge's own, patched out: patches/paneforge@1.0.2.patch),
   * it restyled every element on the page as the drag started and as it
   * ended (the owner's trace of 2026-12-17: 6,744 elements, 103-116ms
   * each; 25,423-36,010 with a long Changes tab, 290-430ms).
   */
  import { Portal } from "bits-ui";

  let {
    vertical = false,
  }: {
    /** The drag is along a vertical group's height: the row resize. */
    vertical?: boolean;
  } = $props();
</script>

<Portal>
  <div
    aria-hidden="true"
    class="fixed inset-0 z-(--layer-top) touch-none select-none cursor-ew-resize data-vertical:cursor-ns-resize"
    data-slot="resizable-cover"
    data-vertical={vertical || undefined}
  ></div>
</Portal>
