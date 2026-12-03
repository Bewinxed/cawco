<!--
  The transcript on its way: a few turns' bones, captured from the
  transcript's own rows (/dev/bones, `transcript-turns`), standing on the
  pane's foot and clearing the composer as the transcript does
  (`--composer-clearance`), so its last row is where the transcript's last
  row will be. The transcript stands mounted under them, unseen and as tall
  as the pane, to measure its rows (SkeletonOf `mounted`, `fill`), and they
  hand their place to it once it reports its rows drawn (`loading` false).
  With no transcript yet (no session in hand, the fleet's first snapshot
  not in), it is the bones alone.
-->
<script lang="ts">
  import { waitWords } from "@cawco/core/words/waits";
  import type { Snippet } from "svelte";
  import transcriptTurnsBones from "#lib/components/ui/skeleton/bones/transcript-turns.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";

  let {
    loading = true,
    children,
  }: {
    /** The transcript has not drawn its rows yet. */
    loading?: boolean;
    /** The transcript, mounted from the start. */
    children?: Snippet;
  } = $props();

  /**
   * The turns' runs in reading order (the reader's name and ask, the
   * agent's name and its two paragraphs, its name again and what it said
   * after its calls): typically the answer runs three lines and what
   * follows the calls two.
   */
  const TYPICAL_LINES = [1, 1, 1, 3, 1, 1, 2];
</script>

<span class="sr-only" role="status">{loading ? "Reading transcript…" : ""}</span
>
<SkeletonOf
  label={waitWords.transcript}
  class="flex-auto"
  bones={transcriptTurnsBones}
  column
  fill
  inset="0 0 var(--composer-clearance, calc(var(--spacing-space-8) * 3))"
  {loading}
  mounted
  place="transcript:turns"
  typical={{ lines: TYPICAL_LINES }}
>
  {@render children?.()}
</SkeletonOf>
