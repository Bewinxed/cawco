<script lang="ts">
  /**
   * The kit's Popover in a frame of its own (its states file's): open under
   * its trigger, drawn in place, out of the top layer (`data-layer-frame`), in a box with room for it
   * (`contain: layout`: its fixed layer stands in the frame and takes its side by the frame's room, not the page's),
   * standing on its trigger as anywhere (anchored.svelte.ts), under the
   * kit's Button as its trigger and holding the kit's Command list, as the
   * model combobox composes them: its rows are the kit's items on the menu
   * item recipe (DESIGN.md, Menu item).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Command from "#lib/components/ui/command/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";

  let {
    rows,
    height,
  }: {
    /** The popover's rows, each its words. */
    rows: string[];
    /** The frame's least height, px: room for the popover under its trigger. */
    height: number;
  } = $props();
</script>

<div
  data-layer-frame
  class="relative min-h-(--frame-h) w-sm max-w-full p-space-4 contain-layout"
  style:--frame-h={`${height}px`}
>
  <Popover.Root open>
    <Popover.Trigger>
      {#snippet child({ props })}
        <Button {...props} variant="neutral">Open</Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content
      align="start"
      forceMount
      onOpenAutoFocus={(event) => event.preventDefault()}
      pad="none"
      side="bottom"
      trapFocus={false}
    >
      <!-- Its first row is not scrolled into view as it mounts: drawn in
           place, that scroll reached the page around the frame (the design
           board, scrolled down to it on load). -->
      <Command.Root disableInitialScroll>
        <Command.List>
          {#each rows as row (row)}
            <Command.Item value={row}>{row}</Command.Item>
          {/each}
        </Command.List>
      </Command.Root>
    </Popover.Content>
  </Popover.Root>
</div>
