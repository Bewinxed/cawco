<!--
  A session's card (SessionCard), loaded with the first card a hover or a
  press opens: it brings the session's live tail and every tool call's
  vocabulary (DelegateTail), which a rail or a chip standing closed never
  draws. Awaited where it stands (Svelte's await in a component's script),
  so the card opens once its module is in, as it would have opened at once.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type SessionCard from "./SessionCard.svelte";

  const props: ComponentProps<typeof SessionCard> = $props();
  const { default: Card } = await import("./SessionCard.svelte");
</script>

<Card {...props} />
