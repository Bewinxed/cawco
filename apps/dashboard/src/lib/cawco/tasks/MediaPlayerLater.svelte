<!--
  CawCo's one player (MediaPlayer), loaded with the first output it plays:
  it brings video.js, which a session page whose outputs are no media never
  draws (LateModule).
-->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import LateModule from "#lib/platform/LateModule.svelte";
  import type MediaPlayer from "./MediaPlayer.svelte";

  const props: ComponentProps<typeof MediaPlayer> = $props();
</script>

<LateModule load={() => import("./MediaPlayer.svelte")}>
  {#snippet children({ default: Player })}
    <Player {...props} />
  {/snippet}
</LateModule>
