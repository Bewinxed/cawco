<script lang="ts">
  /**
   * The desk's one sidebar toggle (`rail-toggle`): one bar item that never
   * moves, in the shell's top leading corner over the rail and the page,
   * which both clip what they hold and slide out from under it. It is the
   * bar's xs control, as Start session and the new tab's + are, its centre
   * on the tabs' line (`top-bar-drop`), so its hover stands inside the bar
   * (owner: "stop putting buttons that when hovered overflow the container
   * they're in"); the bar keeps its room while the sidebar is away (Shell
   * `rail-show`). Its glyph's chevron turns half a turn to point out of the
   * panel, or back into it, its frame still (SidebarToggle), on the slide's
   * clock (Shell `railTurn`, which reads the animations under `ref`). Its
   * glyph mirrors right to left, as the sidebar's side does.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconSidebarToggleLinear } from "#lib/icons.js";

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
  class="absolute top-0 start-0 z-(--layer-bar) flex max-desk:hidden items-center h-top-bar ps-space-2 pt-top-bar-drop pointer-events-none [&>*]:pointer-events-auto"
  style:--turn-dur="var(--duration-slow)"
  bind:this={ref}
>
  <Button
    aria-label={away ? sidebarWords.showSidebar : sidebarWords.hideSidebar}
    {onclick}
    size="icon-xs"
    tone="quiet"
    variant="ghost"
  >
    <IconSidebarToggleLinear {away} class="rtl:-scale-x-100" />
  </Button>
</div>
