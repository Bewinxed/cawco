<script lang="ts">
  /**
   * The kit's Sheet in a frame of its own (its states file's): open from
   * its side over its scrim, drawn in place, out of the top layer (`data-layer-frame`), in a box that
   * holds it (`contain: layout`, so its fixed surface and scrim stand in the
   * frame) and has a width of its own, never past the screen's, its floating header and a body of rows as the kit's Buttons. It
   * stays open: a press outside or Esc leaves it.
   */
  import { cn } from "#lib/utils.js";
  import * as Sheet from "./index.js";
  import SheetRows, { type SheetRow } from "./sheet-rows.svelte";

  let {
    title,
    side,
    rows,
    height,
  }: {
    /** Its title. */
    title: string;
    /** The edge it comes from. */
    side: "left" | "right";
    /** What it lists: each row's words and its glyph. */
    rows: SheetRow[];
    /** The frame's height, px. */
    height: number;
  } = $props();
</script>

<div
  data-layer-frame
  class="relative h-(--frame-h) w-phone max-w-full overflow-clip contain-layout"
  style:--frame-h={`${height}px`}
>
  <Sheet.Root open>
    <Sheet.Content
      escapeKeydownBehavior="ignore"
      interactOutsideBehavior="ignore"
      onOpenAutoFocus={(event) => event.preventDefault()}
      {side}
      {title}
      trapFocus={false}
    >
      <SheetRows class={cn("flex-1", Sheet.scroller)} {rows} />
    </Sheet.Content>
  </Sheet.Root>
</div>
