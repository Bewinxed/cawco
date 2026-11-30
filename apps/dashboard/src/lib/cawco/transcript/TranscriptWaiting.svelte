<!--
  The transcript on its way: a few turns' bones, captured from the
  transcript's own rows (/dev/bones, `transcript-turns`), standing on the
  pane's foot and clearing the composer as the transcript does, so its last
  row is where the transcript's last row will be. The transcript mounts
  under it to measure its rows, so it holds no content of its own: its
  holder takes it away once the rows are drawn.
-->
<script lang="ts">
  import transcriptTurnsBones from "#lib/components/ui/skeleton/bones/transcript-turns.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";

  /**
   * The turns' runs in reading order (the reader's name and ask, the
   * agent's name and its two paragraphs, its name again and what it said
   * after its calls): typically the answer runs three lines and what
   * follows the calls two.
   */
  const TYPICAL_LINES = [1, 1, 1, 3, 1, 1, 2];
</script>

<div
  class="relative flex min-h-0 flex-auto flex-col justify-end overflow-hidden pb-(--turns-foot)"
  role="status"
  style:--turns-foot={"var(--composer-clearance, calc(var(--spacing-space-8) * 3))"}
>
  <span class="sr-only">Reading transcript…</span>
  <SkeletonOf
    bones={transcriptTurnsBones}
    place="transcript:turns"
    loading
    typical={{ lines: TYPICAL_LINES }}
  />
</div>
