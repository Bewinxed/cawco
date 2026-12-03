<script lang="ts" module>
  /** What an option's picture opens into, large: named for what opens. */
  export interface OptionOpen {
    /** Its name, for the screen reader and in its tooltip ("Open 24px"). */
    label: string;
    open: () => void;
  }
</script>

<script lang="ts">
  /**
   * An option that shows its answer (a reply's Pick between designs, a
   * design's directions, picture tiles): what it shows in its own well, and
   * under it the option's name and line standing bare (OptionGroupItem
   * `tile="bare"`), with no card of their own until picked or pointed at;
   * the pick's pill marks the picked one. The owner's pick on the preview
   * pick, 2026-12-01 ("Today"), and his pin there: "since we picked the
   * chrome below, why is this look still here?". Its picture, its name and
   * its line each start on one line across a row (a subgrid of the group's
   * rows, `rows="shown"`), the picture `--spacing-tile-picture-gap` over
   * its name. In a Preview's frame (`preview-frame`) the bare option
   * reaches toward the frame (`tile-bleed`).
   *
   * `open`: its picture opens large (the owner's pin 49 on the design
   * system board: "any of these need to be able to opened in an expanded
   * view"), from one glass symbol floating over the picture's top trailing
   * corner, the kit's glass as a carded Preview floats Open in panel
   * (BlockPreview). A finger sees it always; a resting pointer sees it
   * while it points at the option or focus is in it. It stands in the
   * picture's own cell, so it takes no room as it shows, and comes after
   * the option in the tab order. A press on it opens and never picks: the
   * option under the picture is still the press that answers.
   */
  import type { Snippet } from "svelte";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { IconMaximize } from "#lib/icons.js";
  import OptionGroupItem from "./option-group-item.svelte";

  let {
    value,
    digit,
    id,
    open,
    picture,
    children,
  }: {
    value: string;
    digit?: number;
    id?: string;
    /** What its picture opens into, large; none where it opens into nothing. */
    open?: OptionOpen;
    /** What the option shows, in its own well. */
    picture: Snippet;
    /** Its name and line. */
    children: Snippet;
  } = $props();
</script>

<div
  class="group/shown row-span-3 grid min-w-0 grid-rows-subgrid gap-y-tile-picture-gap"
  data-slot="option-shown"
>
  <!-- The picture and its open act share the first row's one cell. -->
  <div class="col-start-1 row-start-1 grid min-w-0">
    {@render picture()}
  </div>
  <OptionGroupItem {digit} {id} tile="bare" {value}>
    {@render children()}
  </OptionGroupItem>
  {#if open}
    <div
      class="z-1 col-start-1 row-start-1 m-space-3 self-start justify-self-end transition-fade-show can-hover:opacity-0 can-hover:group-hover/shown:opacity-100 can-hover:group-focus-within/shown:opacity-100"
      data-slot="option-open"
    >
      <BarGlass form="group">
        <BarItem
          icon={IconMaximize}
          label={open.label}
          onclick={(event) => {
            event.stopPropagation();
            open.open();
          }}
        />
      </BarGlass>
    </div>
  {/if}
</div>
