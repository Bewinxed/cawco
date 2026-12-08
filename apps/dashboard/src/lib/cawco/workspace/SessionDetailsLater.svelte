<!--
  A session's details card (SessionDetails), loaded with the first card a
  tab opens: it brings the session's model, effort, mode and account
  pickers, which a row of tabs standing closed never draws. Awaited where it
  stands (Svelte's await in a component's script), so the card opens once
  its module is in, as it would have opened at once.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type SessionDetails from "./SessionDetails.svelte";

  const props: ComponentProps<typeof SessionDetails> = $props();
  const { default: Details } = await import("./SessionDetails.svelte");
</script>

<Details {...props} />
