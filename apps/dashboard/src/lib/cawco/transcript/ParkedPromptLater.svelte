<!--
  The parked prompt (ParkedPrompt), loaded with the first one that stands:
  it brings the decision host and its card language (@openuidev), which a
  session page opened with nothing parked never draws. Awaited where it
  stands (Svelte's await in markup), so the server draws it in its first
  screen and the page hydrates it once its module is in, as it would have
  drawn it at once.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type ParkedPrompt from "./ParkedPrompt.svelte";

  const props: ComponentProps<typeof ParkedPrompt> = $props();
  const { default: Parked } = await import("./ParkedPrompt.svelte");
</script>

<Parked {...props} />
