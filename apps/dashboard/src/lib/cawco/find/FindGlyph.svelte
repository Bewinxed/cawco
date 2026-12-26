<script lang="ts">
  /**
   * What a finder row leads with (find-rows.ts `RowGlyph`): its kind's
   * glyph at the size its caller's class gives it, or a session's harness's
   * live mark or a task's (ui/agent-mark, bare: the row is its ground)
   * playing its state. Unseen by a screen reader: the row says its state in words.
   */
  import { AgentMark, TaskMark } from "#lib/components/ui/agent-mark/index.js";
  import type { RowGlyph } from "./find-rows";

  let {
    glyph,
    class: className,
    lead = false,
  }: {
    glyph: RowGlyph;
    class?: string;
    /** It is the glyph of a chip's raised lead (design.css `chip-lead`), which draws it in the other scheme. */
    lead?: boolean;
  } = $props();
</script>

{#if typeof glyph === "function"}
  {const Glyph = $derived(glyph)}
  <Glyph
    aria-hidden="true"
    class={className}
    data-lead-glyph={lead || undefined}
  />
{:else if "task" in glyph}
  <TaskMark state={glyph.task} {...glyph.todos} />
{:else}
  <AgentMark agent={glyph.agent ?? ""} bare size="dot" state={glyph.state} />
{/if}
