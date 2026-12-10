<script lang="ts">
  /**
   * The kit's Drawer in a frame of its own (its states file's): a bottom
   * sheet open at its head, contained in a layer the frame's size (out of
   * the top layer, `data-layer-frame`), its grabber, its header and what
   * the app's message sheet holds (MessageSheet's rows, `Drawer.Rows`), as a phone opens
   * it from a message's handle.
   */
  import * as Drawer from "./index.js";

  let {
    title,
    rows,
    height,
  }: {
    /** Its title. */
    title: string;
    /** What it lists: each action's words, its glyph and what it runs. */
    rows: Drawer.DrawerRow[];
    /** The frame's height, px. */
    height: number;
  } = $props();

  let layer = $state<HTMLElement | null>(null);
</script>

<div
  data-layer-frame
  class="relative h-(--frame-h) w-full overflow-clip ground-here"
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
        <Drawer.Rows {rows} />
      </Drawer.Content>
    </Drawer.Root>
  {/if}
</div>
