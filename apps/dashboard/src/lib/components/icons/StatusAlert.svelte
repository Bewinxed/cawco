<script lang="ts">
  // The warning status's bare exclamation. (StatusMark)
  import type { SVGAttributes } from "svelte/elements";
  import StatusMark from "./StatusMark.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<StatusMark {...rest}
  ><path d="M12 2.5v12.5" /><circle
    cx="12"
    cy="20.75"
    fill="currentColor"
    r="1.75"
    stroke="none"
  /></StatusMark
>
