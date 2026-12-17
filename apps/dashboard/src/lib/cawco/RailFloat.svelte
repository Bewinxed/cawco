<script lang="ts">
  /**
   * The sidebar's toggle on a phone with a conversation's tabs in front: one
   * item in the kit's glass at the group's leading corner, mirroring the
   * pane's at its trailing one (SideSplit) at the same height, so the top bar
   * starts with the tabs (the owner, 2026-12-17). One a group, over the panes
   * a swipe moves and under the composer's cards, as the pane's stands; what
   * the panes hold clears both at rest (`clears-bar-float`). Wider than a
   * phone the top bar holds it (Shell).
   */
  import { sidebarWords } from "@cawco/core/words/sidebar";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconSidebar } from "#lib/icons.js";
  import { phoneRail } from "./phone-rail.svelte";
</script>

<div
  class="pointer-events-none absolute start-items top-items z-3 phone:hidden [&>*]:pointer-events-auto"
  data-chrome
  data-slot="rail-float"
  {@attach phoneRail.toggle}
>
  <BarGlass>
    <BarItem
      data-slot="burger"
      icon={IconSidebar}
      label={sidebarWords.openNavigation}
      onclick={() => {
        phoneRail.open = true;
      }}
      tip={false}
    />
  </BarGlass>
</div>
