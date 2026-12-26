<script lang="ts" module>
  /** What the line says of the page on its way. */
  export interface CoverWaiting {
    /** It has outlasted what it usually takes. */
    late?: boolean;
    line: string;
    /** How long it usually takes, in words, where that is known. */
    usual?: string;
  }
</script>

<script lang="ts">
  /**
   * The preview's line while the page is on its way (PreviewPane
   * `stageWaiting`): the live mark, what is on its way and how long that
   * usually takes. Past that, it says in their place that it is late, with
   * Try again.
   */
  import { previewWords } from "@cawco/core/words/preview";
  import { sheetWords } from "@cawco/core/words/sheet";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";

  let {
    waiting: said,
    onretry,
    retrying = false,
  }: {
    waiting: CoverWaiting;
    onretry?: (() => void) | undefined;
    /** A try is under way. */
    retrying?: boolean | undefined;
  } = $props();
  /** The wait as its owner last named it. */
  let last: CoverWaiting | undefined;
  /**
   * The wait it draws: as it is, and, once its owner names none (the page
   * drawn, or its start failed), as it was: what still stands here reads it
   * as it goes (FrameDown.svelte holds its hop so).
   */
  const waiting = $derived.by(() => {
    last = said ?? last;
    return last as CoverWaiting;
  });
  /** Late with a way back: said only where there is one. */
  const late = $derived(!!waiting.late && !!onretry);
</script>

<div
  class="mark-cap flex flex-wrap items-center gap-items text-tx-2 type-meta animate-fade-in anim-delay-loop group-data-ready/cover:animation-paused group-data-ready/cover:after:animation-paused"
  data-slot="cover-state"
>
  <p class="mark-line m-0 flex min-w-0 items-start gap-items">
    <span class="mark-cell"><LiveDot /></span><span class="min-w-0"
      >{late ? sheetWords.late : waiting.line}</span
    >
  </p>
  {#if onretry && late}
    <!-- The cover takes no press; its way back does. -->
    <span class="pointer-events-auto inline-flex">
      <TryAgain
        said={waiting.line}
        onclick={onretry}
        pending={retrying}
        pendingLabel={previewWords.reloading}
        size="sm"
        variant="neutral"
      />
    </span>
  {:else if waiting.usual}
    <p class="mark-line m-0 flex"><span>{waiting.usual}</span></p>
  {/if}
</div>
