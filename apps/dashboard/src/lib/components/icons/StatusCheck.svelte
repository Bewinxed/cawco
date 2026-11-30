<script lang="ts">
  // The success status's bare check. (StatusMark)
  import type { SVGAttributes } from "svelte/elements";
  import StatusMark from "./StatusMark.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<StatusMark {...rest}><path d="M5 13l4 4L19 7" /></StatusMark>
