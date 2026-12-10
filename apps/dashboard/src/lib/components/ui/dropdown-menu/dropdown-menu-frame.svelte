<script lang="ts">
  /**
   * The kit's DropdownMenu in a frame of its own (its states file's): open
   * under its trigger, drawn in place, out of the top layer (`data-layer-frame`), in a box with room
   * for it (`contain: layout`: its fixed layer stands in the frame and takes its side by the frame's room, not the page's),
   * standing on its trigger as anywhere (anchored.svelte.ts), holding
   * its items, a checkbox item and a separator: the floating surface round
   * the menu item recipe (DESIGN.md, Popover, dropdown; Menu item).
   */
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";

  let {
    items,
    checked,
    height,
  }: {
    /** The menu's items, each its words. */
    items: string[];
    /** A checkbox item's words, under a separator. */
    checked: string;
    /** The frame's least height, px: room for the menu under its trigger. */
    height: number;
  } = $props();

  let on = $state(true);
</script>

<div
  data-layer-frame
  class="relative min-h-(--frame-h) w-sm max-w-full p-space-4 contain-layout"
  style:--frame-h={`${height}px`}
>
  <DropdownMenu.Root open>
    <DropdownMenu.Trigger variant="neutral">Open</DropdownMenu.Trigger>
    <DropdownMenu.Content
      forceMount
      onOpenAutoFocus={(event) => event.preventDefault()}
      trapFocus={false}
      width="regular"
    >
      {#each items as item (item)}
        <DropdownMenu.Item>{item}</DropdownMenu.Item>
      {/each}
      <DropdownMenu.Separator />
      <DropdownMenu.CheckboxItem bind:checked={on}
        >{checked}</DropdownMenu.CheckboxItem
      >
    </DropdownMenu.Content>
  </DropdownMenu.Root>
</div>
