<script lang="ts">
  /**
   * The frame every status mark draws in (StatusCheck, StatusClose,
   * StatusAlert, StatusInfo; ui/icon-tile/status.ts): Solar's 24px grid at
   * its bold glyphs' extent, a 2.5 stroke and round caps. A status's mark
   * stands white on its status's fill in a 16px tile (ui/icon-tile), where
   * Solar's own bold marks, a 1.5 stroke, came to one device pixel and read
   * as barely there (the owner's pin on the board, 2026-11-30).
   */
  import type { Snippet } from "svelte";
  import type { SVGAttributes } from "svelte/elements";

  let {
    children,
    ...rest
  }: SVGAttributes<SVGSVGElement> & { children: Snippet } = $props();
</script>

<svg
  data-house-icon=""
  aria-hidden="true"
  fill="none"
  height="1.2em"
  stroke="currentColor"
  stroke-linecap="round"
  stroke-linejoin="round"
  stroke-width="2.5"
  viewBox="0 0 24 24"
  width="1.2em"
  xmlns="http://www.w3.org/2000/svg"
  {...rest}
>
  {@render children()}
</svg>
