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
   * view"), from one symbol at the trailing end of its name's first line,
   * as tall as that line, a finger's 44px round it. Nothing stands over the
   * picture: floated on its corner, the symbol hid a small drawing's own
   * mark there. A finger sees it always; a resting pointer sees it while it
   * points at the option or focus is in it, its room kept, so nothing moves
   * as it shows. It comes after the option in the tab order. A press on it
   * opens and never picks.
   */
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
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
  class={[
    "group/shown relative isolate row-span-3 grid min-w-0 grid-rows-subgrid gap-x-items gap-y-inside steps-in rounded-sm p-inset option-frame",
    open ? "grid-cols-fluid-auto" : "grid-cols-1",
  ]}
  data-slot="option-shown"
>
  <!-- The option first, so its open act comes after it in the tab order;
       its words stand in the frame's rows under the picture, its name
       (`option-name`) clear of the open act's column. -->
  <OptionGroupItem
    class={open
      ? "col-span-full row-start-2 grid-cols-subgrid *:col-span-full *:data-[slot=option-name]:col-span-1"
      : "row-start-2"}
    {digit}
    {id}
    tile="shown"
    {value}
  >
    {@render children()}
  </OptionGroupItem>
  <!-- The picture in the frame's first row, the picture gap over the name. -->
  <div
    class="pointer-events-none col-span-full col-start-1 row-start-1 mb-inside grid min-w-0 grid-cols-1"
    data-fits
    data-slot="option-picture-cell"
  >
    {@render picture()}
  </div>
  {#if open}
    <!-- A finger's whole 44px is its own: the
         gap the options share between them (`--hit-gap-x`) cut it to the
         option under it, where a press beside the symbol picked. -->
    <div
      class="relative z-1 col-start-2 row-start-2 self-start transition-fade-show can-hover:opacity-0 can-hover:group-hover/shown:opacity-100 can-hover:group-focus-within/shown:opacity-100"
      data-slot="option-open"
      style:--hit-gap-x="initial"
      style:--hit-gap-y="initial"
    >
      <Tip label={open.label}>
        {#snippet children(tip)}
          <Button
            {...tip}
            aria-label={open.label}
            onclick={(event) => {
              event.stopPropagation();
              open.open();
            }}
            size="icon-xs"
            tone="quiet"
            variant="ghost"
          >
            <IconMaximize aria-hidden="true" />
          </Button>
        {/snippet}
      </Tip>
    </div>
  {/if}
</div>
