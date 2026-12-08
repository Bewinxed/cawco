<!--
  A pin's thread card (PinCard), loaded with the first thread opened from a
  comment chip: it brings the composer, the thread's turns and their
  attachments, which a chip standing closed in a line of words never draws.
  Awaited where it stands (Svelte's await in a component's script), so the
  thread opens once its module is in, as it would have opened at once.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type PinCard from "./PinCard.svelte";

  const props: ComponentProps<typeof PinCard> = $props();
  const { default: Card } = await import("./PinCard.svelte");
</script>

<Card {...props} />
