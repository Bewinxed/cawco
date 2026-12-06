<script lang="ts">
  /**
   * Work that failed, on Home: why it stopped in one sentence, then the
   * last line it wrote in the kit's code well, two lines at most (its whole
   * output is in its conversation, which its title opens), then Try again
   * at the acts' end (NeedActs), where the act that lets work go on stands
   * on every card.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconRefresh } from "#lib/icons.js";
  import type { ShapeNeed, ShapeVerdict } from "./home-shape";
  import NeedActs from "./NeedActs.svelte";

  let {
    need,
    onsettled,
  }: {
    need: Extract<ShapeNeed, { kind: "failed" }>;
    onsettled: (verdict: ShapeVerdict) => void;
  } = $props();
</script>

<p class="m-0 type-body text-tx text-pretty">{need.want}</p>
{#if need.log}
  <div class={wellVariants({ look: "code" })} data-slot="log">
    <code class="line-clamp-2 type-code text-tx-2 wrap-anywhere"
      >{need.log}</code
    >
  </div>
{/if}
<NeedActs>
  {#snippet on()}
    <Button
      aria-label="Try {need.title} again"
      icon={IconRefresh}
      label="Try again"
      onclick={() => onsettled("retry")}
      size="sm"
      variant="neutral"
    />
  {/snippet}
</NeedActs>
