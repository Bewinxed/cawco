<script lang="ts">
  /**
   * A value Tune can't write at the scope he chose (tsk-618 stories 13 to
   * 16): never offered as if it could be. Its field stands sunk, and under
   * it one quiet line in the field column says why in the trace's own words,
   * each file by its short name, with what can be done (the refusal's
   * `offers`) as links: the other scope, or Ask the agent, which tells the
   * session the same from → to. Status reads by glyph, then word.
   */
  import type { TuneRefusal, TuneScope } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconWarningTriangle } from "#lib/icons.js";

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
  /** A file in the words by its short name: `option-group-item.svelte:62`, never its whole path. */
  const PATH = /(?:[\w.@~-]+\/)+([\w.-]+\.[a-z]+(?::\d+)?)/giu;
  const said = $derived(stop.words.replace(PATH, "$1"));
</script>

<p
  class="mark-line m-0 flex min-w-0 flex-wrap items-baseline gap-x-space-2 gap-y-space-1 type-meta text-ink-muted"
  data-slot="tune-stop"
>
  <IconWarningTriangle class="size-icon-sm flex-none self-center" data-box />
  <span class="min-w-0 text-pretty wrap-break-word">{said}</span>
  {#if offersOther}
    <Button
      label={other === "every"
        ? tuneFaceWords.useEveryUse
        : tuneFaceWords.useThisLine}
      onclick={() => onscope(other)}
      pad="none"
      size="xs"
      variant="link"
    />
  {/if}
  {#if stop.offers.includes("pin") || !offersOther}
    <Button
      label={tuneFaceWords.askAgent}
      onclick={onask}
      pad="none"
      size="xs"
      variant="link"
    />
  {/if}
</p>
