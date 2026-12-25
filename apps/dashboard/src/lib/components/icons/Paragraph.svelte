<script lang="ts">
  // Solar ships lines of text only as a list or an alignment (list,
  // align-left): this is the paragraph they stand for, drawn to its grid in
  // its two cuts: four lines, the last one short, its first line at full ink
  // over the rest at half in the bold cut.
  import type { SVGAttributes } from "svelte/elements";
  import CutGlyph from "./CutGlyph.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<CutGlyph {...rest}>
  {#snippet linear()}
    <path d="M3 4.5h18M3 9.5h18M3 14.5h18M3 19.5h10" />
  {/snippet}
  {#snippet duotone()}
    <g
      fill="none"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-width="3"
    >
      <path d="M3.5 4.5h17" />
      <path d="M3.5 12h17M3.5 19.5h9" opacity=".5" />
    </g>
  {/snippet}
</CutGlyph>
