<script lang="ts">
  // The danger status's bare close. (StatusMark)
  import type { SVGAttributes } from "svelte/elements";
  import StatusMark from "./StatusMark.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<StatusMark {...rest}><path d="M5.5 5.5l13 13M18.5 5.5l-13 13" /></StatusMark>
