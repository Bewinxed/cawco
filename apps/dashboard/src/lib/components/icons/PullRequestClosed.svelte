<script lang="ts">
  // A pull request closed without merging: GitHub's closed mark, its head's
  // arrow struck to a cross. Solar ships no closed request, so this is
  // Solar's git-pull-request-bold-duotone redrawn on its grid: its rings
  // and the cross at full ink, its lines at half ink.
  import type { SVGAttributes } from "svelte/elements";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<svg
  data-house-icon=""
  aria-hidden="true"
  fill="none"
  height="1.2em"
  stroke="currentColor"
  stroke-linecap="round"
  stroke-width="1.5"
  viewBox="0 0 24 24"
  width="1.2em"
  xmlns="http://www.w3.org/2000/svg"
  {...rest}
>
  <path d="M5 8.75v6.5M19 15.25V11" opacity=".5" />
  <path d="M16.5 2.5l5 5M21.5 2.5l-5 5" />
  <circle cx="5" cy="5" r="3" />
  <circle cx="5" cy="19" r="3" />
  <circle cx="19" cy="19" r="3" />
</svg>
