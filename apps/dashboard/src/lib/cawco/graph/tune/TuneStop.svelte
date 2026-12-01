<script lang="ts">
  /**
   * A value Tune can't write at the scope he chose (tsk-618 stories 13 to
   * 16): never offered as if it could be. It says why in the trace's own
   * words, and offers what can be done (the refusal's `offers`): the other
   * scope, or Ask the agent, which tells the session the same from → to.
   * Status reads by glyph, then word.
   */
  import type { TuneRefusal, TuneScope } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconCommentLinear, IconWarningTriangle } from "#lib/icons.js";

  let {
    stop,
    moves,
    onscope,
    onask,
  }: {
    stop: TuneRefusal;
    /** The scope the face stands on. */
    moves: TuneScope;
    /** The other scope, where it is offered. */
    onscope: (next: TuneScope) => void;
    /** Ask the agent, carrying the change. */
    onask: () => void;
  } = $props();

  const other = $derived<TuneScope>(moves === "line" ? "every" : "line");
  /** A refusal of the page's own (a preview it couldn't draw) offers only the agent; one of the trace offers what it names. */
  const offersOther = $derived(stop.offers.includes(other));
</script>

<div
  class="flex w-full min-w-0 flex-wrap items-start gap-x-space-2 gap-y-space-1 rounded-sm bg-status-attn-bg px-space-2 py-space-2"
  data-slot="tune-stop"
>
  <span class="mark-line flex min-w-0 flex-1 basis-48 items-start gap-space-2">
    <IconWarningTriangle
      class="size-icon-sm flex-none text-status-attn-ink"
      data-box
    />
    <span
      class="min-w-0 type-meta text-status-attn-ink text-pretty wrap-anywhere"
      >{stop.words}</span
    >
  </span>
  <div class="flex flex-none flex-wrap items-center gap-space-1">
    {#if offersOther}
      <Button
        label={other === "every"
          ? tuneFaceWords.useEveryUse
          : tuneFaceWords.useThisLine}
        onclick={() => onscope(other)}
        size="xs"
        variant="outline"
      />
    {/if}
    {#if stop.offers.includes("pin") || !offersOther}
      <Button
        icon={IconCommentLinear}
        label={tuneFaceWords.askAgent}
        onclick={onask}
        size="xs"
        variant="outline"
      />
    {/if}
  </div>
</div>
