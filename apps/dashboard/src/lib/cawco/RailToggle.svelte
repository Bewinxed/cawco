<script lang="ts">
  /**
   * The desk's one sidebar toggle (`rail-toggle`): one bar item that never
   * moves, in the shell's top leading corner, inside a landscape notch's
   * inset as the rail's own rows are, over the rail and the page,
   * which both clip what they hold and slide out from under it. It is the
   * kit's bar item, as every control on the bar is, its centre
   * on the tabs' line (`top-bar-drop`), so its hover stands inside the bar
   * (owner: "stop putting buttons that when hovered overflow the container
   * they're in"); the bar keeps its room while the sidebar is away (Shell
   * `rail-show`). Its glyph's chevron turns half a turn to point out of the
   * panel, or back into it, its frame still (SidebarToggle), on the slide's
   * clock (Shell `railTurn`, which reads the animations under `ref`). Its
   * glyph mirrors right to left, as the sidebar's side does.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconSidebarToggle } from "#lib/icons.js";

  let {
    away,
    onclick,
    ref = $bindable(null),
  }: {
    /** The sidebar is put away: its chevron points out. */
    away: boolean;
    /** Shows the sidebar, or puts it away. */
    onclick: () => void;
    /** The corner, whose animations the shell's slide runs on its own clock. */
    ref?: HTMLElement | null;
  } = $props();
</script>

<div
  data-slot="rail-toggle"
  data-away={away || undefined}
  class="absolute top-0 start-rail-notch z-(--layer-bar) flex max-desk:hidden items-center h-top-bar ps-items pt-top-bar-drop pointer-events-none [&>*]:pointer-events-auto"
  style:--turn-dur="var(--duration-slow)"
  bind:this={ref}
>
  <BarItem
    label={away ? sidebarWords.showSidebar : sidebarWords.hideSidebar}
    {onclick}
  >
    <IconSidebarToggle {away} class="rtl:-scale-x-100" data-slot="bar-symbol" />
  </BarItem>
</div>
