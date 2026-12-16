<script lang="ts">
  // A draft pull request: GitHub's draft mark, its head's branch not drawn
  // through yet, two dots where its line will be. Solar ships no draft, so
  // this is Solar's git-pull-request-bold-duotone redrawn on its grid: its
  // rings and dots at full ink, its base's line at half ink.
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
  <path d="M5 8.75v6.5" opacity=".5" />
  <circle cx="5" cy="5" r="3" />
  <circle cx="5" cy="19" r="3" />
  <circle cx="19" cy="19" r="3" />
  <circle cx="19" cy="5.5" fill="currentColor" r="1.25" stroke="none" />
  <circle cx="19" cy="11" fill="currentColor" r="1.25" stroke="none" />
</svg>
