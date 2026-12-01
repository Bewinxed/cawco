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
   */
  import type { Snippet } from "svelte";
  import OptionGroupItem from "./option-group-item.svelte";

  let {
    value,
    digit,
    id,
    picture,
    children,
  }: {
    value: string;
    digit?: number;
    id?: string;
    /** What the option shows, in its own well. */
    picture: Snippet;
    /** Its name and line. */
    children: Snippet;
  } = $props();
</script>

<div
  class="row-span-3 grid min-w-0 grid-rows-subgrid gap-y-tile-picture-gap"
  data-slot="option-shown"
>
  {@render picture()}
  <OptionGroupItem {digit} {id} tile="bare" {value}>
    {@render children()}
  </OptionGroupItem>
</div>
