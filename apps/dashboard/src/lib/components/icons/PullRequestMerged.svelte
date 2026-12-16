<script lang="ts">
  // A pull request that merged: GitHub's merge mark, the shape developers
  // read as merged without a word. Solar ships git-pull-request but no merge,
  // so this is drawn to Solar's git-pull-request-bold-duotone: the same
  // 24px grid, its three rings (3.75 outer, 1.5 thick) at full ink and its
  // lines at half ink, the branch curving from the base's ring into the one
  // it merged at its side.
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
  <path d="M5 8.75v6.5M5 8.75c0 2.5 1.75 3.25 4.5 3.25h5.75" opacity=".5" />
  <circle cx="5" cy="5" r="3" />
  <circle cx="5" cy="19" r="3" />
  <circle cx="19" cy="12" r="3" />
</svg>
