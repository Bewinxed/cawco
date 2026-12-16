<script lang="ts">
  // Not pushed yet: git's outgoing arrow, as a git client marks the commits
  // ahead of its remote. Drawn at the status marks' weight (StatusMark), so
  // it reads beside their check and close at 16px where Solar's duotone
  // arrow, its stem at half ink, read as a blot.
  import type { SVGAttributes } from "svelte/elements";
  import StatusMark from "./StatusMark.svelte";

  let { ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<StatusMark {...rest}><path d="M12 20V5M5.5 11.5 12 5l6.5 6.5" /></StatusMark>
