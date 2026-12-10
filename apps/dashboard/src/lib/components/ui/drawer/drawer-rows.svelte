<script lang="ts" module>
  import type { Component } from "svelte";

  /** One action a drawer's rows offer: its glyph, its words, what it runs. */
  export interface DrawerRow {
    icon: Component;
    label: string;
    run: () => void;
  }
</script>

<script lang="ts">
  /**
   * A drawer's actions as rows (a message's sheet: Copy, Edit, Fork from
   * here), scrolling beneath the drawer's floating head (sheet-head `sheetScroller`): each
   * a menu row, its glyph and its words, 44px under a finger. A press runs
   * the row after `onpick`, which puts the drawer away.
   */
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { sheetScroller } from "./sheet-head.js";

  let { rows, onpick }: { rows: DrawerRow[]; onpick?: () => void } = $props();
</script>

<div
  data-slot="drawer-rows"
  class={["flex min-h-0 flex-col overflow-y-auto", sheetScroller]}
>
  {#each rows as row (row.label)}
    <button
      class={[
        menuItemVariants(),
        "flex items-center gap-space-3 px-space-3 type-label text-tx can-hover:hover:bg-ui",
      ]}
      data-menu-item
      onclick={() => {
        onpick?.();
        row.run();
      }}
      type="button"
      ><row.icon aria-hidden="true" data-box /><span>{row.label}</span></button
    >
  {/each}
</div>
