<script lang="ts">
  // Solar has no bare plus — every "add" it ships is enclosed in a circle or
  // square, which double-encloses inside pill buttons and reads small on a
  // 32px row. This is the missing glyph, drawn to the set's own grammar in
  // its two cuts (CutGlyph): in a bar's item the linear cut, Solar's 1.5
  // stroke spanning 18 of the 24 units, as its lens and refresh span 20, so
  // a bar's symbols read one size (Close.svelte); everywhere else (a tile, a
  // small button) the bold cut, a 3-unit stroke, 2px on the 16px icon, whole
  // pixels either side of its middle: the 1px linear stroke stood on half a
  // pixel there and read thin and cut off at one end (the owner's pin on the
  // empty tile: "this plus looks chopped from the right on small size").
  import type { SVGAttributes } from "svelte/elements";
  import CutGlyph from "./CutGlyph.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<CutGlyph {...rest}>
  {#snippet linear()}
    <path d="M12 3v18M3 12h18" />
  {/snippet}
  {#snippet duotone()}
    <path
      d="M12 4.5v15M4.5 12h15"
      fill="none"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-width="3"
    />
  {/snippet}
</CutGlyph>
