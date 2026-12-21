<script lang="ts">
  /**
   * The handle of a card a hand sizes and puts away as a drawer: a pill
   * centred in the card's top padding, in the drawer's grabber ink
   * (ui/drawer `grabberVariants`), a step darker under the pointer and in
   * the hand. The drag is the card's own (motion/drag `sizes`, which this
   * is one of the parts of); this draws it, and is what the keys and a
   * reader hold: a separator with the card's height and its ends, stepped by
   * the arrows, Home and End, put back to its default by a double click
   * (`onreset`). Its area is the card's top strip, 44px deep to a finger in
   * its middle; the title row under it takes the same drag across the card.
   */
  import ResizableCover from "./resizable-cover.svelte";
  import { keyed } from "./resize-keys.js";

  let {
    value,
    min,
    max,
    label,
    held = false,
    onresize,
    onreset,
  }: {
    /** The height the card stands at, px. */
    value: number;
    min: number;
    max: number;
    /** What it resizes, read out: "Resize the question". */
    label: string;
    /** A hand is sizing the card: the page is covered for its length, showing the resize cursor. */
    held?: boolean;
    /** A key takes the card to `px`. */
    onresize: (px: number) => void;
    onreset: () => void;
  } = $props();

  function key(event: KeyboardEvent) {
    const next = keyed(event, { axis: "y", max, min, value });
    if (next === null) {
      return;
    }
    event.preventDefault();
    onresize(next);
  }
</script>

<hr
  aria-label={label}
  aria-orientation="horizontal"
  aria-valuemax={Math.round(max)}
  aria-valuemin={Math.round(min)}
  aria-valuenow={Math.round(value)}
  class={[
    "relative m-0 flex h-4 w-25 cursor-ns-resize touch-none select-none items-center justify-center overflow-visible border-0 outline-none",
    "before:h-1 before:w-9 before:rounded-pill before:bg-tx-3 before:content-[''] hover:before:bg-tx-2 in-data-in-hand:before:bg-tx-2",
    "focus-visible:before:outline-2 focus-visible:before:outline-offset-2 focus-visible:before:outline-accent focus-visible:before:outline-solid",
    "motion-safe:before:transition-[background-color] motion-safe:before:duration-(--duration-fast) motion-safe:before:ease-out",
    "after:absolute after:inset-x-0 after:top-0 after:h-full coarse:after:h-control-lg after:content-['']",
  ]}
  data-slot="card-handle"
  ondblclick={onreset}
  onkeydown={key}
  tabindex="0"
/>
{#if held}
  <ResizableCover vertical />
{/if}
