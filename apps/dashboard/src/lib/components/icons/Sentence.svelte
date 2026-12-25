<script lang="ts">
  // Solar has no glyph for one sentence: Paragraph's one line, ended by its
  // full stop, on the same grid and in the same two cuts.
  import type { SVGAttributes } from "svelte/elements";
  import CutGlyph from "./CutGlyph.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<CutGlyph {...rest}>
  {#snippet linear()}
    <path d="M3 12h12.5M20.5 12h.01" />
  {/snippet}
  {#snippet duotone()}
    <path
      d="M3.5 12h10"
      fill="none"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-width="3"
    />
    <circle cx="19.75" cy="12" fill="currentColor" r="2.25" />
  {/snippet}
</CutGlyph>
