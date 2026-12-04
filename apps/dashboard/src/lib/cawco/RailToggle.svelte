<script lang="ts">
  /**
   * The desk's top leading corner (`rail-toggle`): one quiet glass group
   * that never moves, over the rail and the page, which both clip what they
   * hold and slide out from under it. It holds the sidebar's toggle, then
   * Back, Forward and Reload, as a browser's own bar leads. Its items stand
   * on the top bar's centre line (the bar's leading pad, the glass's pad),
   * the sidebar's brand row under the bar, and the bar keeping its room
   * while the sidebar is away (Shell `rail-show`). The toggle's chevron
   * turns half a turn to point out of the panel, or back into it, its
   * frame still (SidebarToggle), on the slide's clock (Shell `railTurn`,
   * which reads the animations under `ref`). Its glyphs mirror right to
   * left, as the sidebar's side does.
   */
  import { detach } from "@cawco/core/detach";
  import { previewWords } from "@cawco/core/words/preview";
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import {
    IconChevronLeft,
    IconChevronRight,
    IconRefreshLinear,
    IconSidebarToggleLinear,
  } from "#lib/icons.js";
  import { invalidateAll } from "$app/navigation";

  let {
    away,
    onclick,
    ref = $bindable(null),
  }: {
    /** The sidebar is put away: the toggle's chevron points out. */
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
  class="pointer-events-none absolute start-0 top-0 z-(--layer-bar) flex h-top-bar items-center ps-space-2 [&>*]:pointer-events-auto"
  bind:this={ref}
>
  <BarGlass form="group">
    <BarItem
      label={away ? sidebarWords.showSidebar : sidebarWords.hideSidebar}
      {onclick}
    >
      <IconSidebarToggleLinear
        {away}
        class="rtl:-scale-x-100"
        data-slot="bar-symbol"
      />
    </BarItem>
    <BarItem
      icon={IconChevronLeft}
      keys="⌘["
      label="Back"
      onclick={() => history.back()}
    />
    <BarItem
      icon={IconChevronRight}
      keys="⌘]"
      label="Forward"
      onclick={() => history.forward()}
    />
    <BarItem
      icon={IconRefreshLinear}
      label={previewWords.reload}
      onclick={() => detach(invalidateAll(), "reload")}
    />
  </BarGlass>
</div>
