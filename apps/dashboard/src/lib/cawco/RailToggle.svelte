<script lang="ts">
  /**
   * The desk's one sidebar toggle (`rail-toggle`): one bar item that never
   * moves, in the shell's top leading corner over the rail and the page,
   * which both clip what they hold and slide out from under it. Its centre
   * stands on the top bar's centre line, where the bar's leading item
   * stands (the bar's leading pad, the glass's pad, half an item), the
   * sidebar's brand row centred on that line beside it (Sidebar
   * `toggleRoom`) and the bar keeping its room while the sidebar is away
   * (Shell `rail-show`). While the sidebar is away its glass (a group's
   * capsule) stands round it, faded in as the sidebar hides and out as it
   * shows; its glyph's chevron turns half a turn to point out of the panel,
   * or back into it, its frame still (SidebarToggle); both on the slide's
   * clock (Shell `railTurn`, which reads the animations under `ref`). Its
   * glyph mirrors right to left, as the sidebar's side does.
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconSidebarToggleLinear } from "#lib/icons.js";

  let {
    away,
    onclick,
    ref = $bindable(null),
  }: {
    /** The sidebar is put away: the toggle stands in its glass, its chevron pointing out. */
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
  class="absolute top-0 start-0 z-(--layer-bar) flex max-desk:hidden items-center h-top-bar ps-space-2 pointer-events-none [&>*]:pointer-events-auto [&>[data-slot=tools]]:before:transition-[opacity] [&>[data-slot=tools]]:before:duration-(--turn-dur) [&>[data-slot=tools]]:before:ease-drawer not-data-away:[&>[data-slot=tools]]:before:opacity-0"
  style:--turn-dur="var(--duration-slow)"
  bind:this={ref}
>
  <BarGlass form="group">
    <!-- Its glass's one item from the server's HTML on (`data-glass-at`,
         which the glass's placing writes again once it has read it, bar-glass
         place.ts): unplaced until then, it stood smaller than its glass and
         grew to it as the page hydrated. -->
    <BarItem
      data-glass-at="only"
      label={away ? sidebarWords.showSidebar : sidebarWords.hideSidebar}
      {onclick}
    >
      <IconSidebarToggleLinear
        {away}
        class="rtl:-scale-x-100"
        data-slot="bar-symbol"
      />
    </BarItem>
  </BarGlass>
</div>
