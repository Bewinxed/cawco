<script lang="ts">
  /**
   * The wide screen's rail as a root of its own (Shell): drawn by the server
   * on every screen, where the stylesheet shows it from the drawer's line up
   * (`desk:flex`), and made live only where the page finds it shown (OwnRoot
   * `live`). A phone's page never hydrates it: under the drawer's line it
   * stands as the server drew it, hidden, until the Shell takes it away.
   */
  import type { Attachment } from "svelte/attachments";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import RegionBoundary from "./RegionBoundary.svelte";
  import Sidebar from "./Sidebar.svelte";

  let {
    narrow,
    scroller,
  }: {
    /** The Shell's narrow answer, null while the server's paint stands. */
    narrow: boolean | null;
    /** The rail's scroll box, kept by the Shell across the drawer's line. */
    scroller: Attachment<HTMLElement>;
  } = $props();
</script>

<RegionBoundary face="line" part="sidebar">
  <!-- The rail floats: a panel a step above the page, the kit's large
       corner, held in from the screen's edges by the bar's inset. -->
  <Elevated as="div" class="min-w-0 flex-1" flush look="panel">
    <Sidebar {narrow} {scroller} toggleRoom />
  </Elevated>
</RegionBoundary>
