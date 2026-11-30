<script lang="ts">
  // The info status's bare mark, the exclamation turned over: Solar ships info only in a circle or a square. (StatusMark)
  import type { SVGAttributes } from "svelte/elements";
  import StatusMark from "./StatusMark.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<StatusMark {...rest}
  ><circle cx="12" cy="3.25" fill="currentColor" r="1.75" stroke="none" /><path
    d="M12 9v12.5"
  /></StatusMark
>
