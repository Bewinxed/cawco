<!--
  The transcript on its way: a few turns' bones, captured from the
  transcript's own rows (/dev/bones, `transcript-turns`), standing on the
  pane's foot and clearing the composer as the transcript does
  (`--composer-clearance`), so its last row is where the transcript's last
  row will be. The transcript stands mounted under them, unseen and as tall
  as the pane, to measure its rows (SkeletonOf `mounted`, `fill`), and they
  hand their place to it once it reports its rows drawn (`loading` false).
  With no transcript yet (no session in hand, the fleet's first snapshot
  not in), it is the bones alone. Under the Real Wait Rule, as the preview's
  cover and the comment rail wait: nothing but the pane's own surface for
  the wait's grace (`graceWhile`, --duration-loop), then the bones. A
  conversation switched to whose history is in hand draws its rows inside
  the grace and builds no bones at all: built at once, they were 2,000 of
  the 4,561 elements a switch styled (shown 1.5-1.8s at 4x CPU, 1.0-1.2s
  without them).
-->
<script lang="ts" module>
  /**
   * The turns' runs in reading order (the reader's name and ask, the
   * agent's name and its two paragraphs, its name again and what it said
   * after its calls): typically the answer runs three lines and what
   * follows the calls two. The room before a transcript's rows draws the
   * same turns (Transcript, `older-room`).
   */
  export const TYPICAL_LINES = [1, 1, 1, 3, 1, 1, 2];
</script>

<script lang="ts">
  import { waitWords } from "@cawco/core/words/waits";
  import type { Snippet } from "svelte";
  import transcriptTurnsBones from "#lib/components/ui/skeleton/bones/transcript-turns.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { graceWhile } from "#lib/platform/grace-while.svelte.js";

  let {
    loading = true,
    drawn = true,
    grace = true,
    children,
  }: {
    /** The transcript has not drawn its rows yet. */
    loading?: boolean;
    /**
     * The bones are drawn: false for a tab put away with nothing mounted
     * under them. Each tab's are two thousand elements (every layout the
     * turns were captured at), and a phone keeping 29 tabs built them all,
     * none of them seen: 62,500 elements, 250MB more of heap, and the tab
     * in front shown 20s later at 4x CPU. Drawn again as the tab is shown,
     * in the same update, so its first frame has them.
     */
    drawn?: boolean;
    /**
     * The bones wait out the grace first (the Real Wait Rule); false, they
     * stand from the first frame: a pane drawn under a finger before its
     * conversation is built (PaneLeaf), where the grace's empty surface was
     * the blank the drag uncovered.
     */
    grace?: boolean;
    /** The transcript, mounted from the start. */
    children?: Snippet;
  } = $props();

  /** The wait has outlasted its grace: the bones stand in. */
  const long = graceWhile(() => loading);
  const bones = $derived(grace ? long.current : loading);
</script>

<span class="sr-only" role="status">{loading ? "Reading transcript…" : ""}</span
>
{#if drawn}
  <SkeletonOf
    label={waitWords.transcript}
    class="flex-auto"
    bones={transcriptTurnsBones}
    column
    fill
    inset="0 0 var(--composer-clearance, calc(var(--spacing-sections) * 3))"
    loading={bones}
    mounted
    place="transcript:turns"
    typical={{ lines: TYPICAL_LINES }}
  >
    {@render children?.()}
  </SkeletonOf>
{:else}
  {@render children?.()}
{/if}
