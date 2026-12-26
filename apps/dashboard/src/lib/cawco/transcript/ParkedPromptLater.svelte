<!--
  The parked prompt (ParkedPrompt), loaded with the first one that stands:
  it brings the decision host and its card language (@openuidev), which a
  session page opened with nothing parked never draws (LateModule).
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import LateModule from "#lib/platform/LateModule.svelte";
  import type ParkedPrompt from "./ParkedPrompt.svelte";

  const props: ComponentProps<typeof ParkedPrompt> = $props();
</script>

<LateModule load={() => import("./ParkedPrompt.svelte")}>
  {#snippet children({ default: Parked })}
    <Parked {...props} />
  {/snippet}
</LateModule>
