<script lang="ts" module>
  /** What a Tune glyph draws: a corner, a box's side or axis, or a corner of a given rounding. */
  export type GlyphKind = "corner" | "across" | "down" | "margin" | "padding";
</script>

<script lang="ts">
  /**
   * Tune's glyphs that Solar has no bare form of, drawn to its grammar (24px
   * grid, 1.5 stroke, round caps, a duotone's second tone at 40%): a
   * rounded corner; a box with its left and right sides drawn (across) or
   * its top and bottom (down); a box inside a dashed box (margin) or a box
   * with an inner box (padding). As Close and Plus are drawn
   * (components/icons), one each where the set ships only a contained one.
   */
  import type { SVGAttributes } from "svelte/elements";

  let {
    kind = "corner",
    ...rest
  }: { kind?: GlyphKind } & SVGAttributes<SVGSVGElement> = $props();
</script>

<svg
  aria-hidden="true"
  fill="none"
  height="1.2em"
  stroke="currentColor"
  stroke-linecap="round"
  stroke-linejoin="round"
  stroke-width="1.5"
  viewBox="0 0 24 24"
  width="1.2em"
  xmlns="http://www.w3.org/2000/svg"
  {...rest}
>
  {#if kind === "corner"}
    <path d="M5 19.5V12a7 7 0 0 1 7-7h7.5" />
    <path d="M19.5 9v10.5H9" opacity="0.4" />
  {:else if kind === "across"}
    <rect height="13" opacity="0.4" rx="2.5" width="13" x="5.5" y="5.5" />
    <path d="M3.5 7v10M20.5 7v10" />
  {:else if kind === "down"}
    <rect height="13" opacity="0.4" rx="2.5" width="13" x="5.5" y="5.5" />
    <path d="M7 3.5h10M7 20.5h10" />
  {:else if kind === "margin"}
    <rect
      height="17"
      rx="3"
      stroke-dasharray="2 3"
      width="17"
      x="3.5"
      y="3.5"
    />
    <rect height="7" opacity="0.4" rx="1.5" width="7" x="8.5" y="8.5" />
  {:else}
    <rect height="17" rx="3" width="17" x="3.5" y="3.5" />
    <rect height="7" opacity="0.4" rx="1.5" width="7" x="8.5" y="8.5" />
  {/if}
</svg>
