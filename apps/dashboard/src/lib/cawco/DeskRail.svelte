<script lang="ts">
  /**
   * The wide screen's rail as a root of its own (Shell): drawn by the server
   * on every screen, where the stylesheet shows it from the drawer's line up
   * (`desk:flex`), and made live only where the page finds it shown (OwnRoot
   * `live`). A phone's page never hydrates it: under the drawer's line it
   * stands as the server drew it, hidden, until the Shell takes it away.
   * The rail stands on the page's ground, no card of its own, under the top
   * bar's corner glass: the pane beside it is the surface one step up. Jump
   * and Files open from its tools, as cards hanging from the bar's glass.
   */
  import type { Attachment } from "svelte/attachments";
  import { barGlass } from "./bar-glass.svelte";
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
  <Sidebar {narrow} onsearch={() => barGlass.toggle("jump")} {scroller} />
</RegionBoundary>
