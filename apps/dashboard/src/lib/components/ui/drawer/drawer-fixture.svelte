<script lang="ts">
  import SheetRows, {
    type SheetRow,
  } from "#lib/components/ui/sheet/sheet-rows.svelte";
  /**
   * The kit's Drawer in a frame of its own (its states file's): a bottom
   * sheet open at its head, contained in a layer the frame's size (out of
   * the top layer, `data-layer-frame`), its grabber, its header and a body of the kit's Buttons,
   * as the phone's sheets compose it.
   */
  import { cn } from "#lib/utils.js";
  import * as Drawer from "./index.js";

  let {
    title,
    rows,
    height,
  }: {
    /** Its title. */
    title: string;
    /** What it lists: each row's words and its glyph. */
    rows: SheetRow[];
    /** The frame's height, px. */
    height: number;
  } = $props();

  let layer = $state<HTMLElement | null>(null);
</script>

<div
  data-layer-frame
  class="relative h-(--frame-h) w-full overflow-clip bg-bg"
  style:--frame-h={`${height}px`}
  bind:this={layer}
>
  {#if layer}
    <Drawer.Root
      container={layer}
      dismissible={false}
      modal={false}
      open
      shouldScaleBackground={false}
    >
      <Drawer.Content
        contained
        modal={false}
        onOpenAutoFocus={(event: Event) => event.preventDefault()}
        {title}
        trapFocus={false}
      >
        <SheetRows class={cn("-mx-4", Drawer.scroller)} {rows} />
      </Drawer.Content>
    </Drawer.Root>
  {/if}
</div>
