<script lang="ts" module>
  /** What the line says of the page on its way, or of what stands in its place. */
  export interface CoverWaiting {
    /** It has outlasted what it usually takes. */
    late?: boolean;
    line: string;
    /** Nothing is on its way: the line says what stands, with no live mark. */
    still?: boolean;
    /** How long it usually takes, in words, where that is known. */
    usual?: string;
  }
</script>

<script lang="ts">
  /**
   * The preview's line while the page is on its way (PreviewPane
   * `stageWaiting`): the live mark, what is on its way and how long that
   * usually takes. Past that, it says in their place that it is late, with
   * Try again. Where the page didn't come, it says what stands in its place,
   * with Try again where that helps.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { previewWords } from "@cawco/core/words/preview";
  import { sheetWords } from "@cawco/core/words/sheet";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";

  let {
    waiting,
    onretry,
    retrying = false,
  }: {
    waiting: CoverWaiting;
    onretry?: (() => void) | undefined;
    /** A try is under way. */
    retrying?: boolean | undefined;
  } = $props();
  /** Late with a way back: said only where there is one. */
  const late = $derived(!!waiting.late && !!onretry);
</script>

<div
  class="mark-cap flex flex-wrap items-center gap-items text-tx-2 type-meta animate-fade-in anim-delay-loop group-data-ready/cover:animation-paused group-data-ready/cover:after:animation-paused"
  data-slot="cover-state"
>
  <p class="mark-line m-0 flex min-w-0 items-start gap-items">
    {#if !waiting.still}
      <span class="mark-cell"><LiveDot /></span>
    {/if}<span class="min-w-0">{late ? sheetWords.late : waiting.line}</span>
  </p>
  {#if onretry && (late || waiting.still)}
    <!-- The cover takes no press; its way back does. -->
    <span class="pointer-events-auto inline-flex">
      <Button
        label={commonWords.tryAgain}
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
