<script lang="ts">
  // The box a local glyph drawn in two cuts stands in (CheckRead, Info,
  // Plug, Subagent): Solar's 24px grid in unplugin's 1.2em box, its linear
  // face inside a small piece (@cawco/icons/cut: a badge, a small button, a
  // bar's item) and its duotone face everywhere else, as each Solar icon's
  // component draws its two cuts (packages/icons compiler.ts).
  import { iconCut } from "@cawco/icons/cut";
  import type { Snippet } from "svelte";
  import type { SVGAttributes } from "svelte/elements";

  let {
    linear,
    duotone,
    ...rest
  }: SVGAttributes<SVGSVGElement> & {
    /** Its linear face's lines, each drawn in Solar's 1.5 stroke, round capped and joined, at full ink. */
    linear: Snippet;
    /** Its duotone face: a body at half ink under its full-ink marks. */
    duotone: Snippet;
  } = $props();
  const cut = iconCut();
</script>

<svg
  aria-hidden="true"
  height="1.2em"
  viewBox="0 0 24 24"
  width="1.2em"
  xmlns="http://www.w3.org/2000/svg"
  {...rest}
>
  {#if cut() === "linear"}
    <g
      fill="none"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="1.5"
    >
      {@render linear()}
    </g>
  {:else}
    {@render duotone()}
  {/if}
</svg>
