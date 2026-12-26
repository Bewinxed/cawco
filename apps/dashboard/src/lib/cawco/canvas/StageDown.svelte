<!--
  A canvas's frame that the proxy's own page stands in (`cawco:down`): it
  comes back by itself (preview/frame-again.svelte.ts), and every frame's
  down state stands over it meanwhile, or the canvas's bare ground while it
  is only on its way to where it is served now.
-->
<script lang="ts">
  import LateModule from "#lib/platform/LateModule.svelte";
  import { pageVisible } from "../page-visible.svelte";
  import { downStatesModule } from "../preview/down-states-module";
  import { FrameAgain } from "../preview/frame-again.svelte";
  import type { Stage } from "./stage.svelte";

  let { stage }: { stage: Stage } = $props();

  const again = new FrameAgain({
    awaits: () =>
      stage.at !== null && stage.src && !(stage.connected || stage.down)
        ? `${stage.loads} ${stage.src}`
        : null,
    hop: () => stage.down?.down ?? null,
    load: (elsewhere) => {
      if (elsewhere) {
        stage.again();
      }
      stage.reload();
    },
    origin: () => stage.origin,
    seen: () => pageVisible.current && stage.at !== null,
    stands: () => stage.connected,
  });
</script>

{#if stage.down}
  {#if again.coming}
    <div class="absolute inset-0 ground-here"></div>
  {:else}
    {const { down, why } = $derived(stage.down)}
    <LateModule load={downStatesModule}>
      {#snippet children({ FrameDown })}
        <FrameDown
          class="absolute inset-0"
          {down}
          onretry={() => stage.reload()}
          {why}
        />
      {/snippet}
    </LateModule>
  {/if}
{/if}
