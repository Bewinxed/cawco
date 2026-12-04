<script lang="ts">
  /**
   * What a finder row leads with (find-rows.ts `RowGlyph`): its kind's
   * glyph at the size its caller's class gives it, or a session's harness's
   * live mark (ui/agent-mark, bare: the row is its ground) playing its
   * state. Unseen by a screen reader: the row says its state in words.
   */
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import type { RowGlyph } from "./find-rows";

  let { glyph, class: className }: { glyph: RowGlyph; class?: string } =
    $props();
</script>

{#if typeof glyph === "function"}
  {@const Glyph = glyph}
  <Glyph aria-hidden="true" class={className} />
{:else}
  <AgentMark agent={glyph.agent ?? ""} bare size="dot" state={glyph.state} />
{/if}
