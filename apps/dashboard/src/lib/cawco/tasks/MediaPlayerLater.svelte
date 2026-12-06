<!--
  CawCo's one player (MediaPlayer), loaded with the first output it plays:
  it brings video.js, which a session page whose outputs are no media never
  draws. Awaited where it stands (Svelte's await in a component's script),
  so the server draws it in the page's first screen and the page hydrates
  it once its module is in.
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type MediaPlayer from "./MediaPlayer.svelte";

  const props: ComponentProps<typeof MediaPlayer> = $props();
  const { default: Player } = await import("./MediaPlayer.svelte");
</script>

<Player {...props} />
