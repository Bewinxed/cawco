<script lang="ts">
  /**
   * Quiet inline explanation under a field that Tune can't write at the chosen
   * scope: short filenames, calm meta tone, and compact link actions for the
   * other scope or handing the change to the agent.
   */
  import type { TuneRefusal, TuneScope } from "@cawco/core/stage-tune";
  import { tuneFaceWords } from "@cawco/core/words/tune";
  import { Button } from "#lib/components/ui/button/index.js";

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
  const offersOther = $derived(stop.offers.includes(other));
  const PATH = /(?:[\w.@~-]+\/)+([\w.-]+\.[a-z]+(?::\d+)?)/giu;
  const said = $derived(stop.words.replace(PATH, "$1"));
</script>

<p
  class="m-0 flex min-w-0 flex-wrap items-baseline gap-x-space-2 gap-y-space-1 pt-space-1 type-meta text-tx-3"
  data-slot="tune-stop"
>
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
