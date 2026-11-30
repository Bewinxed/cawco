<script lang="ts">
  // Solar ships its plug only inside a circle (plug-circle). An icon is the
  // glyph alone (DESIGN.md, The Solar Duotone Rule; the owner, 10-24: "u need
  // to draw similar style icons that are without their containers"), so this
  // is that plug drawn bare at the grid's height, in Solar's grammar: 24px
  // grid, 1.5 strokes with round caps, the body solid at half ink, the prongs
  // and cord at full ink.
  // Inside a small piece (@cawco/icons/cut) its body is drawn in the same
  // 1.5 stroke as its prongs, Solar's linear cut of it, all at full ink.
  import type { SVGAttributes } from "svelte/elements";
  import CutGlyph from "./CutGlyph.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<CutGlyph {...rest}>
  {#snippet linear()}
    <path d="M6 8.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1V11a6 6 0 0 1-12 0z" /><path
      d="M9 2.75V7.5M15 2.75V7.5M12 17v4.25"
    />
  {/snippet}
  {#snippet duotone()}
    <g>
      <path
        d="M6 8.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1V11a6 6 0 0 1-12 0z"
        fill="currentColor"
        opacity=".5"
      />
      <path
        d="M9 2.75V7.5M15 2.75V7.5M12 17v4.25"
        fill="none"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-width="1.5"
      />
    </g>
  {/snippet}
</CutGlyph>
