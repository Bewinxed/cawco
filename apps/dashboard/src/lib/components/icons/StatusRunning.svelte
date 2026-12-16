<script lang="ts">
  // Checks still running: GitHub's amber dot beside a request, the third of
  // its passed, failed and running marks, which the status marks' check and
  // close are the others of. A disc at the status marks' weight (StatusMark's
  // grid), which its caller sets breathing while the checks run.
  import type { SVGAttributes } from "svelte/elements";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<svg
  data-house-icon=""
  aria-hidden="true"
  height="1.2em"
  viewBox="0 0 24 24"
  width="1.2em"
  xmlns="http://www.w3.org/2000/svg"
  {...rest}
>
  <circle cx="12" cy="12" fill="currentColor" r="5.5" />
</svg>
