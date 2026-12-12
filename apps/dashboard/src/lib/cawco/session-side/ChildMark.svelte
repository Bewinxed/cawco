<script lang="ts">
  /**
   * A delegate's mark: its harness's live mark (ui/agent-mark) playing what
   * it does, and in its place, on the house's glyph swap, the check once it
   * is done or the stop once it was cancelled; never a second glyph beside
   * it.
   */
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconStop } from "#lib/icons.js";
  import { boardStore } from "../stores/board.svelte";
  import type { TrayChild } from "../stores/delegates.svelte";
  import { type ChildMarkSlot, childMarkOf } from "./child-state";

  let { child }: { child: TrayChild } = $props();

  const agent = $derived(
    boardStore.instanceIndex.byId.get(child.instanceId)?.harness ?? "other"
  );
</script>

<span
  aria-hidden="true"
  class="grid size-icon-16 flex-none place-items-center mark-size-icon-16"
  data-slot="mark"
>
  <GlyphSwap shows={childMarkOf(child.state)}>
    {#snippet glyph(key: ChildMarkSlot)}
      {#if key === "done"}
        <span class="text-success"><LiveDot size="md" status="done" /></span>
      {:else if key === "cancelled"}
        <IconStop class="block size-icon-16 text-tx-2" />
      {:else}
        <AgentMark {agent} size="dot" state={key} />
      {/if}
    {/snippet}
  </GlyphSwap>
</span>
