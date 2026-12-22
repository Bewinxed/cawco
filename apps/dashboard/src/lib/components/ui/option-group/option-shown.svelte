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
   * design's directions, picture tiles): one raised card (the owner's
   * pick, ask_c2b3b691: "Raised card wraps preview"), its frame a step up
   * off what holds it (theme.css `option-frame`, a `lift`), holding what
   * it shows in its well and, under the well, its name and line. Every
   * step is relative: the frame lifts from where it stands, and the
   * caller's well (a `recess`) is cut a step down from the frame by the
   * ladder's own rule. The option (OptionGroupItem `tile="shown"`) is the
   * words, and its tap area covers the card, so the whole card is the
   * press; the picture takes no press of its own. The pick is the
   * coral ring round the frame. Its picture, its name and its
   * line each start on one line across a row (a subgrid of the group's
   * rows, `rows="shown"`), its one column never wider than the card, so a
   * picture wider than it scrolls in its own well, the picture `--spacing-tile-picture-gap` over
   * its name.
   *
   * `open`: its picture opens large (the owner's pin 49 on the design
   * system board: "any of these need to be able to opened in an expanded
   * view"), from one glass symbol floating over the picture's top trailing
   * corner, the kit's glass as a carded Preview floats Open in panel
   * (BlockPreview). A finger sees it always; a resting pointer sees it
   * while it points at the option or focus is in it. It stands in the
   * picture's own cell, so it takes no room as it shows, and comes after
   * the option in the tab order. A press on it opens and never picks.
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
  class="group/shown relative isolate row-span-3 grid min-w-0 grid-cols-1 grid-rows-subgrid gap-y-inside steps-in rounded-sm p-inset option-frame"
  data-slot="option-shown"
>
  <!-- The option first, so its open act comes after it in the tab order;
       its words stand in the frame's rows under the picture. -->
  <OptionGroupItem class="row-start-2" {digit} {id} tile="shown" {value}>
    {@render children()}
  </OptionGroupItem>
  <!-- The picture in the frame's first row, the picture gap over the name;
       the open act shares its cell. -->
  <div
    class="pointer-events-none col-start-1 row-start-1 mb-inside grid min-w-0 grid-cols-1 *:col-start-1 *:row-start-1"
    data-fits
    data-slot="option-picture-cell"
  >
    <div class="grid min-w-0 grid-cols-1">
      {@render picture()}
    </div>
    {#if open}
      <div
        class="pointer-events-auto relative z-1 m-inset self-start justify-self-end transition-fade-show can-hover:opacity-0 can-hover:group-hover/shown:opacity-100 can-hover:group-focus-within/shown:opacity-100"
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
</div>
